import {
  IMetricsQueryRepository,
  QueryMaxOverTimeArgs,
  RangeQueryResponse,
} from 'src/interfaces/query-metrics.interface';

import {
  AnalyticsEngineTimeSeriesProcessor,
  MetricSample,
} from './analytics-engine-time-series.processor';

/**
 * Cloudflare Analytics Engine SQL binding.
 */
export interface AnalyticsSQLBinding {
  query(args: {
    query: string;
    params?: Record<string, string | number | boolean | null>;
  }): Promise<{
    data: Record<string, unknown>[];
    rows: number;
  }>;
}

/**
 * Maps the API metric name to the metric and field names
 * stored by AnalyticsMetricMapper.
 */
interface MetricMapping {
  metricName: string;
  fieldName: string;
}

const METRIC_MAPPINGS: Record<string, MetricMapping> = {
  repository_issue_open_total: {
    metricName: 'immich_data_repository_issue',
    fieldName: 'open_total',
  },
  repository_pull_request_open_total: {
    metricName: 'immich_data_repository_pull_request',
    fieldName: 'open_total',
  },
  repository_star_total: {
    metricName: 'immich_data_repository_star',
    fieldName: 'total',
  },
  repository_discussion_total: {
    metricName: 'immich_data_repository_discussion',
    fieldName: 'total',
  },
  repository_pull_request_merged_total: {
    metricName: 'immich_data_repository_pull_request',
    fieldName: 'merged_total',
  },
  repository_reddit_subscriber_total: {
    metricName: 'immich_data_repository_reddit_subscriber',
    fieldName: 'total',
  },
  repository_discord_member_total: {
    metricName: 'immich_data_repository_discord_member',
    fieldName: 'total',
  },
};

/**
 * Resolve the API metric name.
 *
 * Example:
 * immich_data:repository_star_total:max1h
 * -> repository_star_total
 */
const getMetricMapping = (metricName: string): MetricMapping => {
  const normalized = metricName
    .replace(/^immich_data:/, '')
    .replace(/:max\d+[hd]$/, '');

  const mapping = METRIC_MAPPINGS[normalized];

  if (!mapping) {
    throw new Error(
      `Unsupported Analytics Engine metric: ${metricName}`,
    );
  }

  return mapping;
};

/**
 * Parse the label expressions supported by the current API.
 *
 * Current API usage:
 * repository_name="immich"
 *
 * Mapper v2 stores repository_name in blob5.
 */
const parseLabels = (
  labels: string[],
): {
  repositoryName?: string;
} => {
  let repositoryName: string | undefined;

  for (const label of labels) {
    const match = label.match(/^([a-zA-Z0-9_]+)="([^"]*)"$/);

    if (!match) {
      throw new Error(
        `Invalid Analytics Engine label expression: ${label}`,
      );
    }

    const [, key, value] = match;

    if (key === 'repository_name') {
      repositoryName = value;
      continue;
    }

    throw new Error(
      `Unsupported Analytics Engine label: ${key}`,
    );
  }

  return { repositoryName };
};

/**
 * Analytics Engine implementation of IMetricsQueryRepository.
 *
 * Mapper v2 blob layout:
 * blob1 = metric name
 * blob2 = field name
 * blob3 = field type
 * blob4 = environment
 * blob5 = repository_name
 * blob6 = org_name
 * blob7 = other tags JSON
 * blob8 = schema version
 *
 * double1 = event timestamp in milliseconds
 * double2 = metric value
 *
 * Analytics Engine timestamp is ingestion time.
 * double1 is the original event timestamp.
 */
export class AnalyticsEngineMetricsQueryRepository
  implements IMetricsQueryRepository
{
  private readonly processor =
    new AnalyticsEngineTimeSeriesProcessor();

  constructor(
    private readonly analytics: AnalyticsSQLBinding,
    private readonly datasetName: string,
    private readonly environment: string,
  ) {}

  async queryMaxOverTime({
    metricName,
    start,
    end,
    step,
    labels,
  }: QueryMaxOverTimeArgs): Promise<RangeQueryResponse> {
    if (!/^[a-zA-Z0-9_]+$/.test(this.datasetName)) {
      throw new Error(
        'Invalid Analytics Engine dataset name',
      );
    }

    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      start > end
    ) {
      throw new Error(
        'Invalid Analytics Engine query time range',
      );
    }

    const mapping = getMetricMapping(metricName);
    const parsedLabels = parseLabels(labels);

    const conditions = [
      'blob1 = $metricName',
      'blob2 = $fieldName',
      'blob4 = $environment',
      'blob7 = $otherTags',
      'blob8 = $schemaVersion',
      'double1 >= $start',
      'double1 <= $end',
    ];

    const params: Record<string, string | number> = {
      metricName: mapping.metricName,
      fieldName: mapping.fieldName,
      environment: this.environment,
      otherTags: '{}',
      schemaVersion: 'v2',
      start,
      end,
    };

    if (parsedLabels.repositoryName !== undefined) {
      conditions.push('blob5 = $repositoryName');
      params.repositoryName = parsedLabels.repositoryName;
    }

    const query = `
      SELECT
        double1 AS event_timestamp,
        double2 AS metric_value
      FROM events.analyticsEngine."${this.datasetName}"
      WHERE timestamp >= NOW() - INTERVAL '3' MONTH
        AND ${conditions.join(' AND ')}
      ORDER BY double1 ASC
      LIMIT 10000
    `;

    const response = await this.analytics.query({
      query,
      params,
    });

    const samples: MetricSample[] = response.data.map((row) => {
      const timestamp = Number(row.event_timestamp);
      const value = Number(row.metric_value);

      if (
        !Number.isFinite(timestamp) ||
        !Number.isFinite(value)
      ) {
        throw new Error(
          'Invalid Analytics Engine query result',
        );
      }

      return {
        timestamp,
        value,
      };
    });

    return this.processor.process(
      samples,
      start,
      end,
      step,
    );
  }
}

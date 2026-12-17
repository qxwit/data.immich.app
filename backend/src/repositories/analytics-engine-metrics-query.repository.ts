import {
  IMetricsQueryRepository,
  QueryMaxOverTimeArgs,
  RangeQueryResponse,
} from 'src/interfaces/query-metrics.interface';

import {
  AnalyticsEngineTimeSeriesProcessor,
  MetricSample,
} from 'src/repositories/analytics-engine-time-series.processor';

export interface AnalyticsSQLBinding {
  query(args: {
    query: string;
    params?: Record<string, string | number | boolean | null>;
  }): Promise<{
    data: Record<string, unknown>[];
    rows: number;
  }>;
}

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
 * Parse a duration string into milliseconds.
 *
 * Supported units:
 * ms, s, m, h, d, w, y
 */
const parseDuration = (step: string): number => {
  const unitMap: Record<string, number> = {
    ms: 1,
    s: 1000,
    m: 60 * 1000,
    h: 60 * 60 * 1000,
    d: 24 * 60 * 60 * 1000,
    w: 7 * 24 * 60 * 60 * 1000,
    y: 365 * 24 * 60 * 60 * 1000,
  };

  const pattern = /(\d+(?:\.\d+)?)(ms|s|m|h|d|w|y)/g;

  let total = 0;
  let consumed = '';
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(step)) !== null) {
    const value = Number(match[1]);
    const unit = match[2];

    if (!Number.isFinite(value) || value <= 0) {
      throw new Error(`Invalid step: ${step}`);
    }

    total += value * unitMap[unit];
    consumed += match[0];
  }

  if (
    consumed !== step ||
    !Number.isFinite(total) ||
    total <= 0
  ) {
    throw new Error(`Unsupported step: ${step}`);
  }

  return total;
};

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

    const interval = parseDuration(step);

    const mapping = getMetricMapping(metricName);
    const parsedLabels = parseLabels(labels);

    /**
     * The first evaluation point is start.
     *
     * max_over_time uses the window:
     * (evaluation - interval, evaluation]
     *
     * Therefore, samples before start are required.
     */
    const queryStart = start - interval;

    const conditions = [
      'blob1 = $metricName',
      'blob2 = $fieldName',
      'blob4 = $environment',
      'blob8 = $schemaVersion',
      'double1 > $queryStart',
      'double1 <= $end',
    ];

    const params: Record<string, string | number> = {
      metricName: mapping.metricName,
      fieldName: mapping.fieldName,
      environment: this.environment,
      schemaVersion: 'v2',
      queryStart,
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

    if (response.rows >= 10000) {
      throw new Error(
        'Analytics Engine query reached the 10000-row limit. ' +
        'Results may be incomplete; refusing to return truncated data.',
      );
    }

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

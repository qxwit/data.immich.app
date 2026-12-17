import {
  IMetricsQueryRepository,
  QueryMaxOverTimeArgs,
  RangeQueryResponse,
} from 'src/interfaces/query-metrics.interface';

import {
  AnalyticsEngineTimeSeriesProcessor,
  MetricSample,
} from './analytics-engine-time-series.processor';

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
 * Maps API metric names to their actual stored field names.
 */
const getMetricFieldName = (metricName: string): string => {
  const normalized = metricName
    .replace(/^immich_data:/, '')
    .replace(/:max\d+[hd]$/, '');

  const mappings: Record<string, string> = {
    repository_issue_open_total: 'open_total',
    repository_pull_request_open_total: 'open_total',
    repository_star_total: 'total',
    repository_discussion_total: 'total',
    repository_pull_request_merged_total: 'merged_total',
    repository_reddit_subscriber_total: 'total',
    repository_discord_member_total: 'total',
  };

  const fieldName = mappings[normalized];

  if (!fieldName) {
    throw new Error(`Unsupported metric field mapping: ${metricName}`);
  }

  return fieldName;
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
      throw new Error('Invalid Analytics Engine dataset name');
    }

    const fieldName = getMetricFieldName(metricName);

    const conditions = [
      'blob1 = $metricName',
      'blob2 = $fieldName',
      'blob5 = $schemaVersion',
      'double1 >= $start',
      'double1 <= $end',
    ];

    const params: Record<string, string | number> = {
      metricName,
      fieldName,
      schemaVersion: 'v1',
      start,
      end,
    };

    labels.forEach((label, index) => {
      const match = label.match(/^([a-zA-Z0-9_]+)="([^"]*)"$/);

      if (!match) {
        throw new Error(`Invalid label expression: ${label}`);
      }

      const key = match[1];
      const value = match[2];

      conditions.push(
        `JSONExtractString(blob4, '${key}') = $label${index}`,
      );

      params[`label${index}`] = value;
    });

    const query = `
      SELECT
        double1 AS event_timestamp,
        double2 AS metric_value
      FROM events.analyticsEngine."${this.datasetName}"
      WHERE ${conditions.join(' AND ')}
      ORDER BY double1 ASC
      LIMIT 10000
    `;

    const response = await this.analytics.query({
      query,
      params,
    });

    const samples: MetricSample[] = response.data.map((row) => ({
      timestamp: Number(row.event_timestamp),
      value: Number(row.metric_value),
    }));

    return this.processor.process(
      samples,
      start,
      end,
      step,
    );
  }
}

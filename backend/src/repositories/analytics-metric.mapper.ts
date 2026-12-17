import { Metric } from 'src/interfaces/metrics.interface';

export const ANALYTICS_METRIC_SCHEMA_VERSION = 'v1';

export interface AnalyticsEngineDataPoint {
  blobs: string[];
  doubles: number[];
  index: string;
}

const MAX_INDEX_LENGTH = 96;
const MAX_BLOB_BYTES = 16 * 1024;

const byteLength = (value: string): number =>
  new TextEncoder().encode(value).length;

export class AnalyticsMetricMapper {
  map(metric: Metric): AnalyticsEngineDataPoint[] {
    if (metric.fields.size === 0) {
      return [];
    }

    const metricName = metric.fullName;

    if (!metricName) {
      throw new Error('Metric name cannot be empty');
    }

    if (byteLength(metricName) > MAX_INDEX_LENGTH) {
      throw new Error(
        `Metric name exceeds Analytics Engine index limit: ${metricName}`,
      );
    }

    const timestamp = metric.timestamp.getTime();

    if (!Number.isFinite(timestamp)) {
      throw new Error('Invalid metric timestamp');
    }

    const tags = JSON.stringify(
      Object.fromEntries(
        [...metric.tags.entries()].sort(([a], [b]) =>
          a.localeCompare(b),
        ),
      ),
    );

    if (byteLength(tags) > MAX_BLOB_BYTES) {
      throw new Error('Metric tags exceed Analytics Engine blob limit');
    }

    const points: AnalyticsEngineDataPoint[] = [];

    for (const [fieldName, field] of metric.fields) {
      const value = Number(field.value);

      if (!Number.isFinite(value)) {
        throw new Error(
          `Invalid metric field value: ${metricName}.${fieldName}`,
        );
      }

      const blobs = [
        metricName,
        fieldName,
        field.type,
        tags,
        ANALYTICS_METRIC_SCHEMA_VERSION,
      ];

      points.push({
        blobs,
        doubles: [timestamp, value],
        index: metricName,
      });
    }

    return points;
  }
}

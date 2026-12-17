import { Metric } from 'src/interfaces/metrics.interface';

export const ANALYTICS_METRIC_SCHEMA_VERSION = 'v2';

export interface AnalyticsEngineDataPoint {
  blobs: string[];
  doubles: number[];
  indexes: string[];
}

const MAX_INDEX_BYTES = 96;
const MAX_BLOB_BYTES = 16 * 1024;

const byteLength = (value: string): number =>
  new TextEncoder().encode(value).length;

const encodeIndex = (parts: string[]): string => {
  const raw = parts.join('|');

  if (byteLength(raw) <= MAX_INDEX_BYTES) {
    return raw;
  }

  // Stable compact fallback.
  // Full labels remain available in blobs.
  let hash = 2166136261;

  for (const char of raw) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }

  return `h:${(hash >>> 0).toString(16)}`;
};

export class AnalyticsMetricMapper {
  map(metric: Metric): AnalyticsEngineDataPoint[] {
    if (metric.fields.size === 0) {
      return [];
    }

    const metricName = metric.fullName;

    if (!metricName) {
      throw new Error('Metric name cannot be empty');
    }

    const timestamp = metric.timestamp.getTime();

    if (!Number.isFinite(timestamp)) {
      throw new Error('Invalid metric timestamp');
    }

    const tags = Object.fromEntries(
      [...metric.tags.entries()].sort(([a], [b]) =>
        a.localeCompare(b),
      ),
    );

    const environment = tags.environment ?? '';
    const repository = tags.repository_name ?? '';
    const organization = tags.org_name ?? '';

    const remainingTags = Object.fromEntries(
      Object.entries(tags).filter(
        ([key]) =>
          !['environment', 'repository_name', 'org_name'].includes(key),
      ),
    );

    const otherTags = JSON.stringify(remainingTags);

    const blobs = [
      metricName,
      '',
      '',
      environment,
      repository,
      organization,
      otherTags,
      ANALYTICS_METRIC_SCHEMA_VERSION,
    ];

    for (const blob of blobs) {
      if (byteLength(blob) > MAX_BLOB_BYTES) {
        throw new Error('Analytics Engine blob exceeds size limit');
      }
    }

    const index = encodeIndex([
      metricName,
      environment,
      repository,
    ]);

    return [...metric.fields.entries()].map(
      ([fieldName, field]) => {
        const value = Number(field.value);

        if (!Number.isFinite(value)) {
          throw new Error(
            `Invalid metric value: ${metricName}.${fieldName}`,
          );
        }

        return {
          blobs: [
            metricName,
            fieldName,
            field.type,
            environment,
            repository,
            organization,
            otherTags,
            ANALYTICS_METRIC_SCHEMA_VERSION,
          ],
          doubles: [timestamp, value],
          indexes: [index],
        };
      },
    );
  }
}

import { describe, expect, it } from 'vitest';
import { Metric } from 'src/interfaces/metrics.interface';
import { AnalyticsMetricMapper } from 'src/repositories/analytics-metric.mapper';

describe('AnalyticsMetricMapper', () => {
  const mapper = new AnalyticsMetricMapper();

  it('should map a metric with one field', () => {
    const metric = Metric.create('star')
      .setPrefix('immich_data')
      .setTimestamp(new Date('2026-12-17T00:00:00.000Z'))
      .addTag('environment', 'production')
      .intField('total', 100);

    const result = mapper.map(metric);

    expect(result).toHaveLength(1);

    expect(result[0]).toEqual({
      blobs: [
        'immich_data_star',
        'total',
        'int',
        '{"environment":"production"}',
        'v1',
      ],
      doubles: [1797465600000, 100],
      index: 'immich_data_star',
    });
  });

  it('should map multiple fields into multiple data points', () => {
    const metric = Metric.create('star')
      .setPrefix('immich_data')
      .intField('total', 100)
      .intField('count', 1);

    const result = mapper.map(metric);

    expect(result).toHaveLength(2);
    expect(result.map((point) => point.blobs[1])).toEqual([
      'total',
      'count',
    ]);
  });

  it('should return an empty array when metric has no fields', () => {
    const metric = Metric.create('star');

    expect(mapper.map(metric)).toEqual([]);
  });

  it('should serialize tags in stable order', () => {
    const metric = Metric.create('star')
      .addTag('repository_name', 'immich')
      .addTag('environment', 'production')
      .intField('total', 100);

    const result = mapper.map(metric);

    expect(result[0].blobs[3]).toBe(
      '{"environment":"production","repository_name":"immich"}',
    );
  });

  it('should preserve negative values', () => {
    const metric = Metric.create('star')
      .intField('count', -1);

    const result = mapper.map(metric);

    expect(result[0].doubles[1]).toBe(-1);
  });
});

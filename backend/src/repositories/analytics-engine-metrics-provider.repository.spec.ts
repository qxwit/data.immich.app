import { describe, expect, it, vi } from 'vitest';
import { Metric } from 'src/interfaces/metrics.interface';
import {
  AnalyticsEngineMetricsPushProvider,
  AnalyticsEngineDatasetBinding,
} from 'src/repositories/analytics-engine-metrics-provider.repository';

describe('AnalyticsEngineMetricsPushProvider', () => {
  it('should write mapped data points to Analytics Engine', () => {
    const writeDataPoint = vi.fn();

    const dataset: AnalyticsEngineDatasetBinding = {
      writeDataPoint,
    };

    const provider = new AnalyticsEngineMetricsPushProvider(dataset);

    const metric = Metric.create('star')
      .setPrefix('immich_data')
      .intField('total', 100)
      .intField('count', 1);

    provider.pushMetric(metric);

    expect(writeDataPoint).toHaveBeenCalledTimes(2);
  });

  it('should not write metrics without fields', () => {
    const writeDataPoint = vi.fn();

    const provider = new AnalyticsEngineMetricsPushProvider({
      writeDataPoint,
    });

    provider.pushMetric(Metric.create('star'));

    expect(writeDataPoint).not.toHaveBeenCalled();
  });

  it('should write the original metric timestamp', () => {
    const writeDataPoint = vi.fn();

    const provider = new AnalyticsEngineMetricsPushProvider({
      writeDataPoint,
    });

    const timestamp = new Date('2026-12-17T00:00:00.000Z');

    const metric = Metric.create('star')
      .setTimestamp(timestamp)
      .intField('total', 100);

    provider.pushMetric(metric);

    expect(writeDataPoint.mock.calls[0][0].doubles?.[0]).toBe(
      timestamp.getTime(),
    );
  });

  it('should allow flush without throwing', async () => {
    const provider = new AnalyticsEngineMetricsPushProvider({
      writeDataPoint: vi.fn(),
    });

    await expect(provider.flush()).resolves.toBeUndefined();
  });
});

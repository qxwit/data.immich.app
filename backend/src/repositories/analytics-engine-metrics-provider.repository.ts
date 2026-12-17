import { Metric } from 'src/interfaces/metrics.interface';
import { IMetricsPushProviderRepository } from 'src/interfaces/metrics-provider.interface';

import {
  AnalyticsEngineDataPoint,
  AnalyticsMetricMapper,
} from './analytics-metric.mapper';

export interface AnalyticsEngineDatasetBinding {
  writeDataPoint(dataPoint: {
    blobs?: string[];
    doubles?: number[];
    indexes?: string[];
  }): void;
}

export class AnalyticsEngineMetricsPushProvider
  implements IMetricsPushProviderRepository
{
  private readonly mapper = new AnalyticsMetricMapper();

  constructor(
    private readonly dataset: AnalyticsEngineDatasetBinding,
  ) {}

  pushMetric(metric: Metric): void {
    const points = this.mapper.map(metric);

    for (const point of points) {
      this.write(point);
    }
  }

  private write(point: AnalyticsEngineDataPoint): void {
    this.dataset.writeDataPoint({
      blobs: point.blobs,
      doubles: point.doubles,
      indexes: point.indexes,
    });
  }

  async flush(): Promise<void> {
    // Analytics Engine writes are non-blocking.
    // This method exists to satisfy the common Provider interface.
  }
}

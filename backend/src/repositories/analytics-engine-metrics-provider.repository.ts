import { Metric } from 'src/interfaces/metrics.interface';
import { IMetricsPushProviderRepository } from 'src/interfaces/metrics-provider.interface';

import {
  AnalyticsEngineDataPoint,
  AnalyticsMetricMapper,
} from 'src/repositories/analytics-metric.mapper';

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
  private readonly mapper: AnalyticsMetricMapper;

  constructor(
    private readonly dataset: AnalyticsEngineDatasetBinding,
  ) {
    this.mapper = new AnalyticsMetricMapper();
  }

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
    // Analytics Engine writeDataPoint is non-blocking.
    // There is no HTTP batch flush operation.
    return Promise.resolve();
  }
}

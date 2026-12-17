import { IMetricsPushProviderRepository } from 'src/interfaces/metrics-provider.interface';

import { InfluxMetricsPushProvider } from 'src/repositories/influx-metrics-provider.repository';
import {
  AnalyticsEngineDatasetBinding,
  AnalyticsEngineMetricsPushProvider,
} from 'src/repositories/analytics-engine-metrics-provider.repository';

export type MetricsWriteBackend =
  | 'victoriametrics'
  | 'analytics-engine'
  | 'dual';

export interface MetricsFactoryEnv {
  METRICS_WRITE_BACKEND?: MetricsWriteBackend;

  VMETRICS_DATA_API_URL: string;
  VMETRICS_DATA_WRITE_TOKEN: string;

  ANALYTICS_DATASET?: AnalyticsEngineDatasetBinding;
}

export function createMetricsProviders(
  env: MetricsFactoryEnv,
): IMetricsPushProviderRepository[] {
  const backend = env.METRICS_WRITE_BACKEND ?? 'victoriametrics';

  const providers: IMetricsPushProviderRepository[] = [];

  if (
    backend === 'victoriametrics' ||
    backend === 'dual'
  ) {
    providers.push(
      new InfluxMetricsPushProvider(
        env.VMETRICS_DATA_API_URL,
        env.VMETRICS_DATA_WRITE_TOKEN,
      ),
    );
  }

  if (
    backend === 'analytics-engine' ||
    backend === 'dual'
  ) {
    if (!env.ANALYTICS_DATASET) {
      throw new Error('ANALYTICS_DATASET binding is required');
    }

    providers.push(
      new AnalyticsEngineMetricsPushProvider(
        env.ANALYTICS_DATASET,
      ),
    );
  }

  return providers;
}

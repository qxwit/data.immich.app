interface WorkerEnv extends Omit<Env, 'ENVIRONMENT' | 'STAGE' | 'DEPLOYMENT_KEY'> {
  SLUG: string;
  ENVIRONMENT: string;
  STAGE: string;
  DEPLOYMENT_KEY: string;
  VMETRICS_DATA_WRITE_TOKEN: string;
  VMETRICS_DATA_READ_TOKEN: string;
  VMETRICS_DATA_API_URL: string;
  GITHUB_APP_ID: string;
  GITHUB_APP_PEM: string;
  GITHUB_APP_INSTALLATION_ID: string;
  REDDIT_OAUTH_CLIENT_ID: string;
  REDDIT_OAUTH_CLIENT_SECRET: string;
  ASSETS: Fetcher;
  METRICS_WRITE_BACKEND:
  | 'victoriametrics'
  | 'analytics-engine'
  | 'dual';

METRICS_QUERY_BACKEND:
  | 'victoriametrics'
  | 'analytics-engine';

ANALYTICS_ENGINE_DATASET: string;

ANALYTICS_ENGINE: {
  writeDataPoint(dataPoint: {
    blobs?: string[];
    doubles?: number[];
    indexes?: string[];
  }): void;
};

ANALYTICS_SQL: {
  query(args: {
    query: string;
    params?: Record<
      string,
      string | number | boolean | null
    >;
  }): Promise<{
    data: Record<string, unknown>[];
    rows: number;
    statistics?: Record<string, number>;
  }>;
};
}

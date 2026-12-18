import { AutoRouter, error, IRequest } from 'itty-router';

import { QueueItem } from 'src/interfaces/queue.interface';

import { CloudflareQueueRepository } from 'src/repositories/cloudflare-queue.repository';
import { GithubRepository } from 'src/repositories/github.repository';

import { InfluxMetricsPushProvider } from 'src/repositories/influx-metrics-provider.repository';
import { AnalyticsEngineMetricsPushProvider } from 'src/repositories/analytics-engine-metrics-provider.repository';

import { MetricsPushRepository } from 'src/repositories/metrics-push.repository';
import { MetricsQueryRepository } from 'src/repositories/metrics-query.repository';
import { AnalyticsEngineMetricsQueryRepository } from 'src/repositories/analytics-engine-metrics-query.repository';

import { ApiWorker } from 'src/workers/api.worker';
import { DiscordIngestWorker } from 'src/workers/discord-ingest.worker';
import { IngestApiWorker } from 'src/workers/ingest-api.worker';
import { IngestProcessorWorker } from 'src/workers/ingest-processor.worker';
import { RedditIngestWorker } from 'src/workers/reddit-ingest.worker';

type FetchRequest = IRequest & Parameters<ExportedHandlerFetchHandler>[0];

type WriteBackend =
  | 'victoriametrics'
  | 'analytics-engine'
  | 'dual';

type QueryBackend =
  | 'victoriametrics'
  | 'analytics-engine';

type MetricsProviders = {
  providers: Array<
    InfluxMetricsPushProvider |
    AnalyticsEngineMetricsPushProvider
  >;
  flush: () => Promise<void>;
};

const asEnvTag = (env: WorkerEnv) =>
  [env.ENVIRONMENT, env.STAGE]
    .filter(Boolean)
    .join('_');

/**
 * Resolve the metrics write backend.
 */
const getWriteBackend = (
  env: WorkerEnv,
): WriteBackend => {
  const value = env.METRICS_WRITE_BACKEND || 'victoriametrics';

  if (
    value !== 'victoriametrics' &&
    value !== 'analytics-engine' &&
    value !== 'dual'
  ) {
    throw new Error(
      `Invalid METRICS_WRITE_BACKEND: ${value}`,
    );
  }

  return value;
};

/**
 * Resolve the metrics query backend.
 */
const getQueryBackend = (
  env: WorkerEnv,
): QueryBackend => {
  const value = env.METRICS_QUERY_BACKEND || 'victoriametrics';

  if (
    value !== 'victoriametrics' &&
    value !== 'analytics-engine'
  ) {
    throw new Error(
      `Invalid METRICS_QUERY_BACKEND: ${value}`,
    );
  }

  return value;
};

/**
 * Create one or more metrics push providers.
 *
 * Supported modes:
 * - victoriametrics
 * - analytics-engine
 * - dual
 */
const createMetricsProviders = (
  env: WorkerEnv,
): MetricsProviders => {
  const backend = getWriteBackend(env);

  const providers: Array<
    InfluxMetricsPushProvider |
    AnalyticsEngineMetricsPushProvider
  > = [];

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
    providers.push(
      new AnalyticsEngineMetricsPushProvider(
        env.ANALYTICS_ENGINE,
      ),
    );
  }

  return {
    providers,

    async flush() {
      const results = await Promise.allSettled(
        providers.map((provider) => provider.flush()),
      );

      const failures = results.filter(
        (
          result,
        ): result is PromiseRejectedResult =>
          result.status === 'rejected',
      );

      if (failures.length > 0) {
        throw new AggregateError(
          failures.map((failure) => failure.reason),
          'One or more metrics providers failed to flush',
        );
      }
    },
  };
};

/**
 * Create the selected metrics query repository.
 */
const createMetricsQueryRepository = (
  env: WorkerEnv,
) => {
  const backend = getQueryBackend(env);

  if (backend === 'analytics-engine') {
    return new AnalyticsEngineMetricsQueryRepository(
      env.ANALYTICS_SQL,
      env.ANALYTICS_ENGINE_DATASET,
      asEnvTag(env),
    );
  }

  return new MetricsQueryRepository(
    env.VMETRICS_DATA_API_URL,
    env.VMETRICS_DATA_READ_TOKEN,
    asEnvTag(env),
  );
};

/**
 * Create API worker.
 *
 * API requests only query metrics.
 */
const newApiWorker = (env: WorkerEnv) => {
  const metricsRepository =
    createMetricsQueryRepository(env);

  return new ApiWorker(metricsRepository);
};

/**
 * Create ingest API worker.
 */
const newIngestApiWorker = (
  env: WorkerEnv,
) => {
  const queue = new CloudflareQueueRepository(
    env.DATA_QUEUE,
  );

  return new IngestApiWorker(queue);
};

/**
 * Validate ingestion slug.
 */
const slugAuth = (
  req: FetchRequest,
  env: WorkerEnv,
) => {
  const slug = env.SLUG;

  if (slug && req.params.slug !== slug) {
    return error(401, 'Unauthorized');
  }
};

const handleError = (err: Error) => {
  return error(500, err.message);
};

/**
 * HTTP routes.
 */
const router = AutoRouter<
  FetchRequest,
  [WorkerEnv, ExecutionContext]
>()
  .get(
    '/api/github',
    (_req, env) =>
      newApiWorker(env).getGithubData(),
  )
  .get(
    '/api/reddit',
    (_req, env) =>
      newApiWorker(env).getRedditData(),
  )
  .get(
    '/api/discord',
    (_req, env) =>
      newApiWorker(env).getDiscordData(),
  )
  .post(
    '/ingest/github/:slug',
    slugAuth,
    async (req, env) =>
      newIngestApiWorker(env)
        .onGithubEvent(await req.json())
        .catch(handleError)
        .then(
          () => new Response(null, { status: 204 }),
        ),
  );

export default {
  //fetch: router.fetch,
  fetch: async (request, env, ctx) => {
    const url = new URL(request.url);
    if (
      url.pathname.startsWith('/api/') ||
      url.pathname.startsWith('/ingest/')
    ) {
      return router.fetch(request, env, ctx);
    }
    return env.ASSETS.fetch(request);
  },
  /**
   * Queue consumer.
   */
  queue: async (batch, env) => {
    const metricsProviders =
      createMetricsProviders(env);

    const metricsRepository =
      new MetricsPushRepository(
        'immich_data_repository',
        {},
        metricsProviders.providers,
      );

    const githubRepository =
      new GithubRepository(
        env.GITHUB_APP_ID,
        env.GITHUB_APP_PEM,
        env.GITHUB_APP_INSTALLATION_ID,
      );

    const ingestProcessWorker =
      new IngestProcessorWorker(
        metricsRepository,
        githubRepository,
        asEnvTag(env),
      );

    try {
      if (batch.queue.startsWith('data-ingest')) {
        await ingestProcessWorker.handleMessages(batch);
      }
    } finally {
      await metricsProviders.flush();
    }
  },

  /**
   * Scheduled ingestion.
   */
  scheduled: async (event, env) => {
    const metricsProviders =
      createMetricsProviders(env);

    const metricsRepository =
      new MetricsPushRepository(
        'immich_data_repository',
        {},
        metricsProviders.providers,
      );

    const redditWorker =
      new RedditIngestWorker(
        metricsRepository,
        asEnvTag(env),
        {
          clientId: env.REDDIT_OAUTH_CLIENT_ID,
          clientSecret: env.REDDIT_OAUTH_CLIENT_SECRET,
        },
      );

    const discordWorker =
      new DiscordIngestWorker(
        metricsRepository,
        asEnvTag(env),
      );

    try {
      await Promise.all([
        redditWorker.fetchAndStoreCurrentMetrics('immich'),
        discordWorker.fetchAndStoreCurrentMetrics('immich'),
      ]);
    } finally {
      await metricsProviders.flush();
    }
  },
} satisfies ExportedHandler<WorkerEnv, QueueItem>;

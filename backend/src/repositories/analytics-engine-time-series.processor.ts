export interface MetricSample {
  timestamp: number;
  value: number;
}

export class AnalyticsEngineTimeSeriesProcessor {
  private readonly durationMap: Record<string, number> = {
    '1h': 60 * 60 * 1000,
    '6h': 6 * 60 * 60 * 1000,
    '12h': 12 * 60 * 60 * 1000,
    '1d': 24 * 60 * 60 * 1000,
    '7d': 7 * 24 * 60 * 60 * 1000,
  };

  process(
    samples: MetricSample[],
    start: number,
    end: number,
    step: string,
  ): { values: [number, number][] }[] {
    const interval = this.durationMap[step];

    if (!interval) {
      throw new Error(`Unsupported step: ${step}`);
    }

    const sorted = [...samples].sort(
      (a, b) => a.timestamp - b.timestamp,
    );

    const result: [number, number][] = [];

    for (
      let evaluation = start;
      evaluation <= end;
      evaluation += interval
    ) {
      const windowStart = evaluation - interval;

      const values = sorted
        .filter(
          (sample) =>
            sample.timestamp > windowStart &&
            sample.timestamp <= evaluation,
        )
        .map((sample) => sample.value);

      if (values.length > 0) {
        result.push([
          evaluation / 1000,
          Math.max(...values),
        ]);
      }
    }

    return [
      {
        values: this.interpolate(result, start, end, interval),
      },
    ];
  }

  private interpolate(
    values: [number, number][],
    start: number,
    end: number,
    interval: number,
  ): [number, number][] {
    if (values.length === 0) {
      return [];
    }

    const result: [number, number][] = [];

    for (
      let time = start;
      time <= end;
      time += interval
    ) {
      const seconds = time / 1000;

      const current = values.find(
        ([timestamp]) => timestamp === seconds,
      );

      if (current) {
        result.push(current);
        continue;
      }

      const previous = [...values]
        .reverse()
        .find(([timestamp]) => timestamp < seconds);

      const next = values.find(
        ([timestamp]) => timestamp > seconds,
      );

      if (previous && next) {
        const ratio =
          (seconds - previous[0]) /
          (next[0] - previous[0]);

        result.push([
          seconds,
          previous[1] +
            ratio * (next[1] - previous[1]),
        ]);
      }
    }

    return result;
  }
}

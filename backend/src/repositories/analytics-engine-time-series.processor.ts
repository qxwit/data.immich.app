export interface MetricSample {
  timestamp: number;
  value: number;
}

export class AnalyticsEngineTimeSeriesProcessor {
  /**
   * Parse Prometheus-compatible duration strings.
   *
   * Supported units:
   * ms, s, m, h, d, w, y
   *
   * Examples:
   * 30s, 5m, 1h, 1d, 7d
   */
  private parseDuration(step: string): number {
    const unitMap: Record<string, number> = {
      ms: 1,
      s: 1000,
      m: 60 * 1000,
      h: 60 * 60 * 1000,
      d: 24 * 60 * 60 * 1000,
      w: 7 * 24 * 60 * 60 * 1000,
      y: 365 * 24 * 60 * 60 * 1000,
    };

    const pattern = /(\d+(?:\.\d+)?)(ms|s|m|h|d|w|y)/g;

    let total = 0;
    let consumed = '';
    let match: RegExpExecArray | null;

    while ((match = pattern.exec(step)) !== null) {
      const value = Number(match[1]);
      const unit = match[2];

      if (!Number.isFinite(value) || value <= 0) {
        throw new Error(`Invalid step: ${step}`);
      }

      total += value * unitMap[unit];
      consumed += match[0];
    }

    if (
      consumed !== step ||
      !Number.isFinite(total) ||
      total <= 0
    ) {
      throw new Error(`Unsupported step: ${step}`);
    }

    return total;
  }

  /**
   * Calculate max_over_time for each evaluation timestamp.
   *
   * Window semantics:
   * (evaluation - interval, evaluation]
   *
   * This matches the Prometheus range selector's
   * left-open, right-closed time window.
   */
  process(
    samples: MetricSample[],
    start: number,
    end: number,
    step: string,
  ): { values: [number, number][] }[] {
    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      start > end
    ) {
      throw new Error('Invalid query time range');
    }

    const interval = this.parseDuration(step);

    const sorted = [...samples]
      .filter(
        (sample) =>
          Number.isFinite(sample.timestamp) &&
          Number.isFinite(sample.value),
      )
      .sort((a, b) => a.timestamp - b.timestamp);

    const rawValues: [number, number][] = [];

    /**
     * Monotonic deque for sliding-window maximum.
     *
     * Each item stores its original sample index.
     */
    const deque: number[] = [];

    let head = 0;
    let sampleIndex = 0;

    for (
      let evaluation = start;
      evaluation <= end;
      evaluation += interval
    ) {
      const windowStart = evaluation - interval;

      /**
       * Add all samples whose timestamp is
       * less than or equal to the evaluation time.
       */
      while (
        sampleIndex < sorted.length &&
        sorted[sampleIndex].timestamp <= evaluation
      ) {
        const sample = sorted[sampleIndex];

        while (
          deque.length > head &&
          sorted[deque[deque.length - 1]].value <= sample.value
        ) {
          deque.pop();
        }

        deque.push(sampleIndex);
        sampleIndex++;
      }

      /**
       * Remove samples outside the left-open window.
       */
      while (
        head < deque.length &&
        sorted[deque[head]].timestamp <= windowStart
      ) {
        head++;
      }

      /**
       * No sample in the current window:
       * leave a gap for interpolate().
       */
      if (head >= deque.length) {
        continue;
      }

      const maxSample = sorted[deque[head]];

      rawValues.push([
        evaluation / 1000,
        maxSample.value,
      ]);
    }

    return [
      {
        values: this.interpolate(
          rawValues,
          start,
          end,
          interval,
        ),
      },
    ];
  }

  /**
   * Fill missing evaluation points using linear interpolation.
   *
   * This follows VictoriaMetrics interpolate():
   * use the nearest previous and next non-empty points.
   *
   * Missing points before the first sample or after
   * the last sample remain missing.
   */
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

    let rightIndex = 0;
    let leftIndex = -1;

    for (
      let time = start;
      time <= end;
      time += interval
    ) {
      const seconds = time / 1000;

      while (
        rightIndex < values.length &&
        values[rightIndex][0] < seconds
      ) {
        leftIndex = rightIndex;
        rightIndex++;
      }

      if (
        rightIndex < values.length &&
        values[rightIndex][0] === seconds
      ) {
        result.push(values[rightIndex]);
        continue;
      }

      if (
        leftIndex >= 0 &&
        rightIndex < values.length
      ) {
        const previous = values[leftIndex];
        const next = values[rightIndex];

        const ratio =
          (seconds - previous[0]) /
          (next[0] - previous[0]);

        const interpolatedValue =
          previous[1] +
          ratio * (next[1] - previous[1]);

        result.push([
          seconds,
          interpolatedValue,
        ]);
      }
    }

    return result;
  }
}

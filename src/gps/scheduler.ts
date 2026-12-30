/** Acquisition uses selected IQ windows, so it can search less often while
 * tracking/recording still consume every input sample. Work is paid for with
 * measured wall-time credit; expensive cells create debt instead of backing
 * up the live sample queue indefinitely. This never changes RF integration. */
export class GpsSearchScheduler {
  private credit = 0;
  private estimate = 0.5;
  limited = false;
  cells = 0;
  budgetMs = 0;
  reset(): void {
    this.credit = 0;
    this.estimate = 0.5;
    this.limited = false;
  }
  run(
    rfMs: number,
    mandatoryMs: number,
    maximum: number,
    search: () => void,
    clock = () => performance.now()
  ): number {
    const budget = Math.min(6, Math.max(0, rfMs * 0.35 - mandatoryMs));
    this.budgetMs = budget;
    this.cells = 0;
    this.credit = Math.min(Math.max(6, this.estimate), this.credit + budget);
    if (budget === 0) {
      this.credit = Math.min(0, this.credit);
      this.limited = true;
      return 0;
    }
    const start = clock();
    while (
      this.cells < maximum &&
      this.credit >= this.estimate &&
      (this.cells === 0 || clock() - start + this.estimate <= budget)
    ) {
      const before = clock();
      search();
      const cost = Math.max(0.01, clock() - before);
      this.credit -= cost;
      this.estimate = 0.75 * this.estimate + 0.25 * cost;
      this.cells++;
    }
    this.limited = this.cells < maximum;
    return clock() - start;
  }
}

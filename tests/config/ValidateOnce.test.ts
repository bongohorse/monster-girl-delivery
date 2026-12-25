import { describe, expect, it, vi } from 'vitest';
import { validateOnce } from '../../src/config/ValidateOnce';

interface TestConfig {
  readonly steps: ReadonlyArray<{ size: number }>;
}

const createCheck = () => {
  const validate = vi.fn(({ steps }: Readonly<TestConfig>) => {
    if (steps.some(({ size }) => size <= 0)) throw new RangeError('size');
  });
  return { check: validateOnce(validate), validate };
};

describe('validateOnce', () => {
  it('checks a configuration that cannot change a single time', () => {
    const { check, validate } = createCheck();
    const config = Object.freeze({ steps: Object.freeze([Object.freeze({ size: 1 })]) });
    check(config);
    check(config);
    expect(validate).toHaveBeenCalledTimes(1);
  });

  it('refuses an invalid configuration every time', () => {
    const { check } = createCheck();
    const config = Object.freeze({ steps: Object.freeze([Object.freeze({ size: 0 })]) });
    expect(() => check(config)).toThrow(RangeError);
    expect(() => check(config)).toThrow(RangeError);
  });

  it('notices a later change anywhere in a configuration that is not frozen throughout', () => {
    const { check } = createCheck();
    const step = { size: 1 };
    const config = Object.freeze({ steps: Object.freeze([step]) });
    check(config);
    step.size = 0;
    expect(() => check(config)).toThrow(RangeError);
  });
});

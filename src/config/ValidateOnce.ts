const isDeeplyFrozen = (value: unknown): boolean =>
  typeof value !== 'object' ||
  value === null ||
  (Object.isFrozen(value) && Object.values(value).every(isDeeplyFrozen));

/**
 * Remembers which configurations have passed `validate`. The simulation asks for its difficulty and
 * pacing many times per frame, and checking the same constant every time took half of a frame's
 * simulation. Only a configuration that nobody can change any more is remembered.
 */
export const validateOnce = <Config extends object>(
  validate: (config: Readonly<Config>) => void,
): ((config: Readonly<Config>) => void) => {
  const valid = new WeakSet<Readonly<Config>>();
  return (config) => {
    if (valid.has(config)) return;
    validate(config);
    if (isDeeplyFrozen(config)) valid.add(config);
  };
};

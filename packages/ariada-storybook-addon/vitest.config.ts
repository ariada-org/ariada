// Tests are collected both beside the source and in a separate directory.
//
// WHY. The configuration collected only `tests/**`. The guard for markup
// stripping lay in `src/` beside what it guards — and never ran once. It
// looked like coverage: file in place, telling name, correct contents.
// Removing the fix did not fail it, because there was nothing to fail.
//
// A test nobody runs and a test that passes look the same colour from a distance.
export default { test: { include: ['src/**/*.test.ts', 'tests/**/*.test.ts'] } };

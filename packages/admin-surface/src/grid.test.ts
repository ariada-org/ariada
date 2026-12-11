import { describe, expect, it } from 'vitest';

import {
  ADMIN_GRID_SCHEMA,
  OPERATOR_DASHBOARD_PROFILE_SCHEMA,
  AdminSurfaceValidationError,
  defineAdminGridSurface,
  defineOperatorDashboardProfile,
  validateAdminGridSurface,
  validateOperatorDashboardProfile,
  type AdminGridSurface,
  type OperatorDashboardProfile,
} from './index.js';

const GRID: AdminGridSurface = {
  schemaVersion: ADMIN_GRID_SCHEMA,
  id: 'operator.traffic-board',
  title: 'Source productivity',
  rowKey: 'id',
  columns: [
    { key: 'name', label: 'Source', kind: 'text', pin: 'left' },
    { key: 'productivity', label: 'Productivity', kind: 'score', renderer: 'bar', colorRamp: { good: 'high' } },
    { key: 'owedRatio', label: 'Owed ratio', kind: 'ratio', renderer: 'ramp', colorRamp: { good: 'high' } },
    { key: 'debt', label: 'Debt', kind: 'count', renderer: 'ramp', align: 'right' },
  ],
  rowActions: [
    { key: 'stop_trade', label: 'Stop', confirm: { reasonRequired: true }, endpoint: '/api/traffic/stop' },
    { key: 'ban', label: 'Ban', danger: true, confirm: { reasonRequired: true }, endpoint: '/api/traffic/ban' },
  ],
  defaultSort: { key: 'productivity', dir: 'desc' },
};

describe('AdminGridSurface contract', () => {
  it('accepts a well-formed grid surface', () => {
    expect(validateAdminGridSurface(GRID)).toHaveLength(0);
    expect(() => defineAdminGridSurface(GRID)).not.toThrow();
  });

  it('freezes the defined surface', () => {
    const g = defineAdminGridSurface(GRID);
    expect(Object.isFrozen(g)).toBe(true);
    expect(Object.isFrozen(g.columns)).toBe(true);
  });

  it('rejects duplicate column keys', () => {
    const bad = { ...GRID, columns: [...GRID.columns, GRID.columns[0]] };
    expect(validateAdminGridSurface(bad).some((i) => i.code === 'grid.column.key.duplicate')).toBe(true);
  });

  it('rejects an unknown metric kind', () => {
    const bad = { ...GRID, columns: [{ key: 'x', label: 'X', kind: 'bogus' }] };
    expect(validateAdminGridSurface(bad).some((i) => i.code === 'grid.column.kind.invalid')).toBe(true);
  });

  it('rejects an unknown renderer', () => {
    const bad = { ...GRID, columns: [{ key: 'x', label: 'X', kind: 'count', renderer: 'neon' }] };
    expect(validateAdminGridSurface(bad).some((i) => i.code === 'grid.column.renderer.invalid')).toBe(true);
  });

  it('rejects a non-same-origin or scheme endpoint (guarded runtime only)', () => {
    const bad = { ...GRID, rowActions: [{ key: 'ban', label: 'Ban', confirm: { reasonRequired: true }, endpoint: 'https://evil.example/ban' }] };
    expect(validateAdminGridSurface(bad).some((i) => i.code === 'grid.action.endpoint.invalid')).toBe(true);
    const protoRel = { ...GRID, rowActions: [{ key: 'ban', label: 'Ban', confirm: { reasonRequired: true }, endpoint: '//evil/ban' }] };
    expect(validateAdminGridSurface(protoRel).some((i) => i.code === 'grid.action.endpoint.invalid')).toBe(true);
  });

  it('rejects a defaultSort referencing an undeclared column', () => {
    const bad = { ...GRID, defaultSort: { key: 'nope', dir: 'desc' } };
    expect(validateAdminGridSurface(bad).some((i) => i.code === 'grid.sort.key.invalid')).toBe(true);
  });
});

describe('OperatorDashboardProfile contract', () => {
  const profile = {
    schemaVersion: OPERATOR_DASHBOARD_PROFILE_SCHEMA,
    id: 'smartcj',
    label: 'SmartCJ',
    columns: ['name', 'owedRatio', 'debt', 'productivity'],
    actions: ['stop_trade', 'ban'],
    sort: { key: 'owedRatio', dir: 'desc' as const },
    terminology: { name: 'Trader' },
    density: 'compact' as const,
  };

  it('accepts a profile that selects only declared columns/actions', () => {
    expect(validateOperatorDashboardProfile(profile, GRID)).toHaveLength(0);
    expect(() => defineOperatorDashboardProfile(profile, GRID)).not.toThrow();
  });

  it('validates without a grid (shape only)', () => {
    expect(validateOperatorDashboardProfile(profile)).toHaveLength(0);
  });

  it('rejects a column the grid does not declare', () => {
    const bad = { ...profile, columns: ['name', 'ghost'] };
    expect(validateOperatorDashboardProfile(bad, GRID).some((i) => i.code === 'profile.column.unknown')).toBe(true);
  });

  it('rejects an action the grid does not declare', () => {
    const bad = { ...profile, actions: ['nuke'] };
    expect(validateOperatorDashboardProfile(bad, GRID).some((i) => i.code === 'profile.action.unknown')).toBe(true);
  });

  it('rejects a sort key that is not one of the profile columns', () => {
    const bad = { ...profile, sort: { key: 'debt2', dir: 'desc' } };
    expect(validateOperatorDashboardProfile(bad, GRID).some((i) => i.code === 'profile.sort.key.invalid')).toBe(true);
  });

  it('HARD INVARIANT: fails closed on any visual-skin key', () => {
    for (const key of ['css', 'className', 'style', 'skin', 'stylesheet', 'theme']) {
      const bad = { ...profile, [key]: 'anything' };
      const issues = validateOperatorDashboardProfile(bad, GRID);
      expect(issues.some((i) => i.code === 'profile.visual.forbidden')).toBe(true);
      expect(() => defineOperatorDashboardProfile(bad, GRID)).toThrow(AdminSurfaceValidationError);
    }
  });

  it('allows accent (the one permitted visual knob)', () => {
    const withAccent = { ...profile, accent: '#0d9488' };
    expect(validateOperatorDashboardProfile(withAccent, GRID)).toHaveLength(0);
  });

  it('refuses an accent that is not a colour, since it becomes one in a stylesheet', () => {
    // The only visual knob a profile may carry, and the only one that went
    // unchecked: whatever arrived was handed to the theme as its accent colour.
    for (const accent of ['red; background: url(http://x)', 'javascript:1', '#12', 'rgb(0,0,0)', '']) {
      const issues = validateOperatorDashboardProfile({ ...profile, accent }, GRID);
      // The value goes into the assertion itself rather than a second argument:
      // `expect` takes one, and a failure has to say which accent was refused.
      expect({ accent, codes: issues.map((i) => i.code) }).toMatchObject({
        accent,
        codes: expect.arrayContaining(['profile.accent.invalid']),
      });
    }
  });

  it('accepts a colour written the way a person writes one, and the wire form too', () => {
    // A check that refused everything would pass the test above and be worth
    // nothing, so both accepted spellings are named here.
    for (const accent of ['#0d9488', '0d9488', '#0D9488']) {
      expect({
        accent,
        issues: validateOperatorDashboardProfile({ ...profile, accent }, GRID),
      }).toEqual({ accent, issues: [] });
    }
  });

  it('lets the type describe a profile with no row actions', () => {
    // A type-level guard, because the change this holds is a type. Making
    // `actions` required again turns this into a compile error, which the
    // runtime tests cannot see: they build their objects by spreading, and a
    // spread is happy either way.
    const readOnlyProfile: OperatorDashboardProfile = {
      schemaVersion: OPERATOR_DASHBOARD_PROFILE_SCHEMA,
      id: 'read-only',
      label: 'Read only',
      columns: ['name'],
    };
    expect(readOnlyProfile.actions).toBeUndefined();
  });

  it('accepts a profile that offers no row actions', () => {
    // The type said actions was required while this validator accepted its
    // absence and the one consumer wrote `actions ?? []`. A board that only
    // reads is a reasonable thing to describe; the type was the wrong half.
    const { actions: _actions, ...withoutActions } = profile;
    expect(validateOperatorDashboardProfile(withoutActions, GRID)).toHaveLength(0);
  });
});

export function assertValidProfile(profile) {
  if (!profile || typeof profile !== 'object') {
    throw new Error('DecisionProfile must be an object');
  }
  if (typeof profile.name !== 'string' || !/^[a-z][a-z0-9-]*$/.test(profile.name)) {
    throw new Error(`DecisionProfile.name must be kebab-case, got "${profile.name}"`);
  }
  if (typeof profile.positiveClassification !== 'string' || profile.positiveClassification.trim() === '') {
    throw new Error(`DecisionProfile "${profile.name}" must define positiveClassification`);
  }
  if (!Array.isArray(profile.rules) || profile.rules.length === 0) {
    throw new Error(`DecisionProfile "${profile.name}" must define a non-empty rules array`);
  }
  for (const rule of profile.rules) {
    if (!rule || typeof rule.name !== 'string' || typeof rule.evaluate !== 'function') {
      throw new Error(`DecisionProfile "${profile.name}" contains an invalid rule`);
    }
  }
  if (!profile.validator || typeof profile.validator.validate !== 'function') {
    throw new Error(`DecisionProfile "${profile.name}" must provide a validator with validate()`);
  }
}

export class ProfileRegistry {
  constructor() {
    this.profilesByName = new Map();
  }

  register(profile, { override = false } = {}) {
    assertValidProfile(profile);
    if (!override && this.profilesByName.has(profile.name)) {
      throw new Error(`DecisionProfile "${profile.name}" is already registered`);
    }
    this.profilesByName.set(profile.name, profile);
    return this;
  }

  has(name) {
    return this.profilesByName.has(name);
  }

  get(name) {
    const profile = this.profilesByName.get(name);
    if (profile === undefined) {
      const available = this.list().join(', ') || '(none)';
      throw new Error(`Unknown decision profile "${name}" (registered: ${available})`);
    }
    return profile;
  }

  list() {
    return [...this.profilesByName.keys()].sort();
  }
}

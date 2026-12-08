import type { SkillId } from './skill.ts';

// The caller picks the error for a list of problems, so each data file and each kind of
// request input fails with an error class of its own.
export type IssuesErrorFactory = (issues: readonly string[]) => Error;

// An error that carries every problem found, so one run reports them all.
class IssuesError extends Error {
  readonly issues: readonly string[];

  constructor(heading: string, issues: readonly string[]) {
    super(`${heading}: ${issues.join('; ')}`);
    this.name = new.target.name;
    this.issues = issues;
  }
}

// data/skills.json is malformed or its parent links are broken. Not an overlay error: a
// duplicate skill id has nothing to do with the hand-written prerequisites.
export class InvalidSkillGraphError extends IssuesError {
  constructor(issues: readonly string[]) {
    super('Invalid skill graph', issues);
  }
}

// data/skill-overlay.json is malformed or breaks a rule of docs/domain.md section 3.
export class InvalidOverlayError extends IssuesError {
  constructor(issues: readonly string[]) {
    super('Invalid skill overlay', issues);
  }
}

// data/goal-templates.json is malformed or breaks a rule of docs/domain.md section 6.
export class InvalidGoalTemplatesError extends IssuesError {
  constructor(issues: readonly string[]) {
    super('Invalid goal templates', issues);
  }
}

// A lookup used an id that is not in the graph. Unlike the start-up errors above this is not a
// start-up failure: it reaches callers at run time and the HTTP layer maps it.
export class UnknownSkillError extends Error {
  readonly skillId: SkillId;

  constructor(skillId: SkillId) {
    super(`Unknown skill id: ${String(skillId)}`);
    this.name = new.target.name;
    this.skillId = skillId;
  }
}

// No stored skill profile has this id. Raised by the caller that looks one up, not by the
// repository, which answers "not found" with undefined.
export class SkillProfileNotFoundError extends Error {
  readonly profileId: number;

  constructor(profileId: number) {
    super(`Skill profile ${String(profileId)} not found`);
    this.name = new.target.name;
    this.profileId = profileId;
  }
}

// The profile has no stored path version yet, or none with this number. Raised by the caller
// that looks one up, like SkillProfileNotFoundError.
export class PathVersionNotFoundError extends Error {
  readonly profileId: number;
  readonly version: number | undefined;

  constructor(profileId: number, version?: number) {
    super(
      version === undefined
        ? `Skill profile ${String(profileId)} has no path version yet`
        : `Path version ${String(version)} of skill profile ${String(profileId)} not found`,
    );
    this.name = new.target.name;
    this.profileId = profileId;
    this.version = version;
  }
}

// Another request stored this version number of the profile first (docs/domain.md section 9).
export class PathVersionConflictError extends Error {
  readonly profileId: number;
  readonly version: number;

  constructor(profileId: number, version: number, options?: ErrorOptions) {
    super(
      `Path version ${String(version)} of skill profile ${String(profileId)} is already stored`,
      options,
    );
    this.name = new.target.name;
    this.profileId = profileId;
    this.version = version;
  }
}

// Only a step of the latest path version can be marked done (docs/domain.md section 9).
export class PathStepNotFoundError extends Error {
  readonly skillId: SkillId;
  readonly version: number;

  constructor(skillId: SkillId, version: number) {
    super(`Skill ${String(skillId)} is not a step of path version ${String(version)}`);
    this.name = new.target.name;
    this.skillId = skillId;
    this.version = version;
  }
}

// A skill profile breaks a rule that only the whole list can show, such as a skill listed twice
// (docs/domain.md section 4). Like UnknownSkillError it reaches callers at run time and the
// HTTP layer maps it.
export class InvalidProfileError extends IssuesError {
  constructor(issues: readonly string[]) {
    super('Invalid skill profile', issues);
  }
}

// A goal's targets or exclusions break a whole-list rule, such as a skill listed twice
// (docs/domain.md section 7). Kept apart from InvalidProfileError: the request holds no profile,
// so the client must fix a different input.
export class InvalidGoalError extends IssuesError {
  constructor(issues: readonly string[]) {
    super('Invalid goal', issues);
  }
}

// Steps built by hand require each other in a circle, so no order exists. Overlay cycles are
// rejected at start-up, so only a broken caller can get here: it is a bug, and the HTTP layer
// answers it with a generic 500.
export class CyclicStepsError extends Error {
  readonly skillIds: readonly SkillId[];

  constructor(skillIds: readonly SkillId[]) {
    super(`Cannot order steps that require each other in a cycle: ${skillIds.join(', ')}`);
    this.name = new.target.name;
    this.skillIds = skillIds;
  }
}

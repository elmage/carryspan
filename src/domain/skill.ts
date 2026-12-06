export type SkillId = number;

export interface Skill {
  readonly id: SkillId;
  readonly name: string;
  // null for a root. A category parent is a soft hint, never a prerequisite (docs/domain.md section 2).
  readonly parentId: SkillId | null;
}

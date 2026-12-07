CREATE TABLE `skill_profile_skills` (
	`profile_id` integer NOT NULL,
	`skill_id` integer NOT NULL,
	`level` integer NOT NULL,
	`years_of_experience` real NOT NULL,
	PRIMARY KEY(`profile_id`, `skill_id`),
	FOREIGN KEY (`profile_id`) REFERENCES `skill_profiles`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "skill_profile_skills_skill_id_is_positive" CHECK("skill_profile_skills"."skill_id" > 0),
	CONSTRAINT "skill_profile_skills_level_is_stored" CHECK("skill_profile_skills"."level" in (1, 2, 3, 4)),
	CONSTRAINT "skill_profile_skills_years_not_negative" CHECK("skill_profile_skills"."years_of_experience" >= 0)
);
--> statement-breakpoint
CREATE TABLE `skill_profiles` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`goal_type` text NOT NULL,
	`goal_text` text NOT NULL,
	`daily_minutes` integer NOT NULL,
	CONSTRAINT "skill_profiles_daily_minutes_in_range" CHECK("skill_profiles"."daily_minutes" between 15 and 480),
	CONSTRAINT "skill_profiles_goal_type_is_known" CHECK("skill_profiles"."goal_type" in ('role', 'project', 'stack')),
	CONSTRAINT "skill_profiles_goal_text_length" CHECK(length("skill_profiles"."goal_text") between 1 and 500)
);

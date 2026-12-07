CREATE TABLE `path_versions` (
	`profile_id` integer NOT NULL,
	`version` integer NOT NULL,
	`total_hours` integer NOT NULL,
	`steps` text NOT NULL,
	`warnings` text NOT NULL,
	PRIMARY KEY(`profile_id`, `version`),
	FOREIGN KEY (`profile_id`) REFERENCES `skill_profiles`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "path_versions_version_is_positive" CHECK("path_versions"."version" >= 1),
	CONSTRAINT "path_versions_total_hours_not_negative" CHECK("path_versions"."total_hours" >= 0),
	CONSTRAINT "path_versions_steps_is_a_list" CHECK(json_type("path_versions"."steps") = 'array'),
	CONSTRAINT "path_versions_warnings_is_a_list" CHECK(json_type("path_versions"."warnings") = 'array')
);

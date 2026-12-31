CREATE TABLE `goal` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`title` text NOT NULL,
	`description` text,
	`goal_type` text NOT NULL,
	`status` text NOT NULL,
	`target_date` text,
	`created_at` integer NOT NULL,
	CONSTRAINT "goal_type_check" CHECK("goal"."goal_type" IN ('project', 'milestone', 'metric', 'pursuit')),
	CONSTRAINT "goal_status_check" CHECK("goal"."status" IN ('active', 'paused', 'achieved', 'dropped'))
);

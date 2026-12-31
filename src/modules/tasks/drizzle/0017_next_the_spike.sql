CREATE TABLE `task_recurrence_rule_tag` (
	`rule_id` integer NOT NULL,
	`tag_id` integer NOT NULL,
	PRIMARY KEY(`rule_id`, `tag_id`),
	FOREIGN KEY (`rule_id`) REFERENCES `task_recurrence_rule`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`tag_id`) REFERENCES `task_tag`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `task_recurrence_rule_tag_tag_idx` ON `task_recurrence_rule_tag` (`tag_id`);--> statement-breakpoint
CREATE TABLE `task_tag` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `task_tag_link` (
	`task_id` integer NOT NULL,
	`tag_id` integer NOT NULL,
	PRIMARY KEY(`task_id`, `tag_id`),
	FOREIGN KEY (`task_id`) REFERENCES `task`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`tag_id`) REFERENCES `task_tag`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `task_tag_link_tag_idx` ON `task_tag_link` (`tag_id`);
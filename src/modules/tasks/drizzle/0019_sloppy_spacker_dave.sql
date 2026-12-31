CREATE TABLE `task_schedule` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`task_id` integer NOT NULL,
	`date` text NOT NULL,
	`start_time` text NOT NULL,
	`duration_minutes` integer NOT NULL,
	`note` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`task_id`) REFERENCES `task`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "task_schedule_duration_check" CHECK("task_schedule"."duration_minutes" BETWEEN 1 AND 1440)
);
--> statement-breakpoint
CREATE INDEX `task_schedule_date_idx` ON `task_schedule` (`date`);--> statement-breakpoint
CREATE INDEX `task_schedule_task_idx` ON `task_schedule` (`task_id`);
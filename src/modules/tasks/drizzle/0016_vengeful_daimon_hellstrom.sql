ALTER TABLE `task` ADD `completed_by_parent` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `task` ADD `deleted_by_parent` integer DEFAULT false NOT NULL;
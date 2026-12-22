ALTER TABLE `habit` ADD `unit` text;--> statement-breakpoint
ALTER TABLE `habit` ADD `step` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `habit` ADD `weekdays` integer;--> statement-breakpoint
ALTER TABLE `habit_log` ADD `amount` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `habit_settings_history` ADD `weekdays` integer;
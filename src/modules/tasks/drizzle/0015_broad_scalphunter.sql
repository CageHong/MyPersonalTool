PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_habit` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`period_type` text NOT NULL,
	`target` integer,
	`unit` text,
	`step` integer DEFAULT 1 NOT NULL,
	`weekdays` integer,
	`sort_order` integer NOT NULL,
	`exclude_from_summary` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT "habit_period_type_check" CHECK("__new_habit"."period_type" IN ('daily', 'weekly', 'monthly', 'weekdays')),
	CONSTRAINT "habit_target_check" CHECK("__new_habit"."target" IS NULL OR "__new_habit"."target" >= 1),
	CONSTRAINT "habit_step_check" CHECK("__new_habit"."step" >= 1),
	CONSTRAINT "habit_weekdays_check" CHECK(("__new_habit"."period_type" = 'weekdays' AND "__new_habit"."weekdays" BETWEEN 1 AND 127) OR ("__new_habit"."period_type" <> 'weekdays' AND "__new_habit"."weekdays" IS NULL))
);
--> statement-breakpoint
INSERT INTO `__new_habit`("id", "name", "period_type", "target", "unit", "step", "weekdays", "sort_order", "exclude_from_summary", "created_at") SELECT "id", "name", "period_type", "target", "unit", "step", "weekdays", "sort_order", "exclude_from_summary", "created_at" FROM `habit`;--> statement-breakpoint
DROP TABLE `habit`;--> statement-breakpoint
ALTER TABLE `__new_habit` RENAME TO `habit`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE TABLE `__new_habit_settings_history` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`habit_id` integer NOT NULL,
	`period_type` text NOT NULL,
	`target` integer,
	`weekdays` integer,
	`effective_from` text NOT NULL,
	FOREIGN KEY (`habit_id`) REFERENCES `habit`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "habit_settings_history_period_type_check" CHECK("__new_habit_settings_history"."period_type" IN ('daily', 'weekly', 'monthly', 'weekdays')),
	CONSTRAINT "habit_settings_history_target_check" CHECK("__new_habit_settings_history"."target" IS NULL OR "__new_habit_settings_history"."target" >= 1),
	CONSTRAINT "habit_settings_history_weekdays_check" CHECK(("__new_habit_settings_history"."period_type" = 'weekdays' AND "__new_habit_settings_history"."weekdays" BETWEEN 1 AND 127) OR ("__new_habit_settings_history"."period_type" <> 'weekdays' AND "__new_habit_settings_history"."weekdays" IS NULL))
);
--> statement-breakpoint
INSERT INTO `__new_habit_settings_history`("id", "habit_id", "period_type", "target", "weekdays", "effective_from") SELECT "id", "habit_id", "period_type", "target", "weekdays", "effective_from" FROM `habit_settings_history`;--> statement-breakpoint
DROP TABLE `habit_settings_history`;--> statement-breakpoint
ALTER TABLE `__new_habit_settings_history` RENAME TO `habit_settings_history`;--> statement-breakpoint
CREATE INDEX `habit_settings_history_habit_effective_idx` ON `habit_settings_history` (`habit_id`,`effective_from`);--> statement-breakpoint
CREATE TABLE `__new_habit_log` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`habit_id` integer NOT NULL,
	`date` text NOT NULL,
	`amount` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`habit_id`) REFERENCES `habit`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "habit_log_amount_check" CHECK("__new_habit_log"."amount" >= 1)
);
--> statement-breakpoint
INSERT INTO `__new_habit_log`("id", "habit_id", "date", "amount", "created_at") SELECT "id", "habit_id", "date", "amount", "created_at" FROM `habit_log`;--> statement-breakpoint
DROP TABLE `habit_log`;--> statement-breakpoint
ALTER TABLE `__new_habit_log` RENAME TO `habit_log`;--> statement-breakpoint
CREATE INDEX `habit_log_habit_date_idx` ON `habit_log` (`habit_id`,`date`);
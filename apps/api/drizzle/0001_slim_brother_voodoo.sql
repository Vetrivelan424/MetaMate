CREATE TABLE `browser_workers` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`product_id` text NOT NULL,
	`authorized_origin` text NOT NULL,
	`service_principal_id` text NOT NULL,
	`state` text DEFAULT 'offline' NOT NULL,
	`lease_expires_at` text,
	`last_heartbeat_at` text,
	`created_at` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`service_principal_id`) REFERENCES `service_principals`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `browser_workers_workspace_idx` ON `browser_workers` (`workspace_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `browser_workers_principal_unique` ON `browser_workers` (`service_principal_id`);
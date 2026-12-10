CREATE TABLE `demo_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`product_id` text NOT NULL,
	`link_id` text NOT NULL,
	`worker_id` text NOT NULL,
	`room_name` text NOT NULL,
	`state` text DEFAULT 'preparing' NOT NULL,
	`failure_code` text,
	`created_at` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`link_id`) REFERENCES `demo_links`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`worker_id`) REFERENCES `browser_workers`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `demo_sessions_room_name_unique` ON `demo_sessions` (`room_name`);--> statement-breakpoint
CREATE INDEX `demo_sessions_workspace_product_idx` ON `demo_sessions` (`workspace_id`,`product_id`);--> statement-breakpoint
CREATE INDEX `demo_sessions_worker_state_idx` ON `demo_sessions` (`worker_id`,`state`);
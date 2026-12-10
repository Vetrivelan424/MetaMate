CREATE TABLE `expert_invitations` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`session_id` text NOT NULL,
	`employee_id` text NOT NULL,
	`expertise` text NOT NULL,
	`question` text NOT NULL,
	`state` text DEFAULT 'invited' NOT NULL,
	`expires_at` text NOT NULL,
	`responded_at` text,
	`joined_at` text,
	`created_at` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`session_id`) REFERENCES `demo_sessions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `expert_invitations_session_state_idx` ON `expert_invitations` (`session_id`,`state`);--> statement-breakpoint
CREATE INDEX `expert_invitations_employee_state_idx` ON `expert_invitations` (`employee_id`,`state`);
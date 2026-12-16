ALTER TABLE `products` ADD `new_arrival` boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE `products` ADD `add_to_cart_enabled` boolean DEFAULT true NOT NULL;
--> statement-breakpoint
ALTER TABLE `products` ADD `buy_now_enabled` boolean DEFAULT true NOT NULL;
--> statement-breakpoint
ALTER TABLE `products` ADD `whatsapp_enabled` boolean DEFAULT true NOT NULL;

CREATE TABLE "onroad_auth"."EmailChange" (
	"tokenHash" text PRIMARY KEY NOT NULL,
	"userId" text NOT NULL,
	"authVersion" integer NOT NULL,
	"method" text NOT NULL,
	"newEmail" text,
	"expiresAt" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "onroad_auth"."EmailChange" ADD CONSTRAINT "EmailChange_userId_User_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."User"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
CREATE UNIQUE INDEX "EmailChange_user_key" ON "onroad_auth"."EmailChange" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "EmailChange_expiry_idx" ON "onroad_auth"."EmailChange" USING btree ("expiresAt");--> statement-breakpoint
REVOKE ALL ON "onroad_auth"."EmailChange" FROM PUBLIC;
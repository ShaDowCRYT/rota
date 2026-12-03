CREATE TABLE "team_shards" (
	"team_id" uuid PRIMARY KEY NOT NULL,
	"shard" smallint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "team_shards_shard_check" CHECK ("team_shards"."shard" >= 0)
);

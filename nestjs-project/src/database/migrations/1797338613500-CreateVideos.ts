import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateVideos1797338613500 implements MigrationInterface {
  name = 'CreateVideos1797338613500';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."videos_status_enum" AS ENUM('draft', 'processing', 'ready', 'error')`,
    );
    await queryRunner.query(
      `CREATE TABLE "videos" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "title" character varying(255) NOT NULL, "channel_id" uuid NOT NULL, "original_filename" character varying(255) NOT NULL, "content_type" character varying(255) NOT NULL, "size_bytes" bigint NOT NULL, "object_key" character varying(1024) NOT NULL, "multipart_upload_id" character varying(1024), "status" "public"."videos_status_enum" NOT NULL DEFAULT 'draft', "duration_seconds" integer, "source_metadata" jsonb, "thumbnail_object_key" character varying(1024), "failure_category" character varying(100), "upload_completed_at" TIMESTAMP WITH TIME ZONE, "processed_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "CHK_videos_size_bytes_positive" CHECK ("size_bytes" > 0), CONSTRAINT "PK_e4c86c0cf95aff16e9fb8220f6b" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_videos_status_updated_at" ON "videos" ("status", "updated_at") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_videos_channel_created_at" ON "videos" ("channel_id", "created_at") `,
    );
    await queryRunner.query(
      `ALTER TABLE "videos" ADD CONSTRAINT "FK_023a8e4f3f1a34ff3d8ca04a4cc" FOREIGN KEY ("channel_id") REFERENCES "channels"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "videos" DROP CONSTRAINT "FK_023a8e4f3f1a34ff3d8ca04a4cc"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_videos_channel_created_at"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_videos_status_updated_at"`,
    );
    await queryRunner.query(`DROP TABLE "videos"`);
    await queryRunner.query(`DROP TYPE "public"."videos_status_enum"`);
  }
}

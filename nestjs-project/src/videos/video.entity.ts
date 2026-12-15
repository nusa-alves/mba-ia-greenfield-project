import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Channel } from '../channels/entities/channel.entity';

export enum VideoStatus {
  DRAFT = 'draft',
  PROCESSING = 'processing',
  READY = 'ready',
  ERROR = 'error',
}

@Entity('videos')
@Check('CHK_videos_size_bytes_positive', '"size_bytes" > 0')
@Index('IDX_videos_channel_created_at', ['channel_id', 'created_at'])
@Index('IDX_videos_status_updated_at', ['status', 'updated_at'])
export class Video {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 255 })
  title: string;

  @Column({ type: 'uuid' })
  channel_id: string;

  @Column({ type: 'varchar', length: 255 })
  original_filename: string;

  @Column({ type: 'varchar', length: 255 })
  content_type: string;

  @Column({ type: 'bigint' })
  size_bytes: string;

  @Column({ type: 'varchar', length: 1024 })
  object_key: string;

  @Column({ type: 'varchar', length: 1024, nullable: true })
  multipart_upload_id: string | null;

  @Column({ type: 'enum', enum: VideoStatus, default: VideoStatus.DRAFT })
  status: VideoStatus;

  @Column({ type: 'integer', nullable: true })
  duration_seconds: number | null;

  @Column({ type: 'jsonb', nullable: true })
  source_metadata: Record<string, unknown> | null;

  @Column({ type: 'varchar', length: 1024, nullable: true })
  thumbnail_object_key: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  failure_category: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  upload_completed_at: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  processed_at: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  created_at: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updated_at: Date;

  @ManyToOne(() => Channel, (channel) => channel.videos, { nullable: false })
  @JoinColumn({ name: 'channel_id', referencedColumnName: 'id' })
  channel: Channel;
}

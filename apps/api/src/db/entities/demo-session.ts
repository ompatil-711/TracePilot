import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from "typeorm";

@Entity("demo_sessions")
export class DemoSession {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @Column({ name: "token_hash", type: "varchar", length: 64, unique: true })
  tokenHash!: string;

  @Column({ name: "ip_hash", type: "varchar", length: 64, nullable: true })
  ipHash!: string | null;

  @CreateDateColumn({ name: "created_at", type: "timestamptz" })
  createdAt!: Date;

  @Index("demo_sessions_expires_at_idx")
  @Column({ name: "expires_at", type: "timestamptz" })
  expiresAt!: Date;
}

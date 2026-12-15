import { NestFactory } from '@nestjs/core';
import { DatabaseModule } from './database.module';
import { ConfigModule } from '../config/config.module';
import { MigrationService } from './migration.service';
import { Module } from '@nestjs/common';

@Module({
  imports: [ConfigModule, DatabaseModule],
})
class MigrationCliModule {}

async function main(): Promise<void> {
  const app = await NestFactory.createApplicationContext(MigrationCliModule, {
    logger: ['error', 'warn', 'log'],
  });
  try {
    const migrations = app.get(MigrationService);
    const applied = await migrations.runMigrations();
    console.log(
      applied.length > 0
        ? `Applied migrations: ${applied.join(', ')}`
        : 'No pending migrations.',
    );
  } finally {
    await app.close();
  }
}

void main();

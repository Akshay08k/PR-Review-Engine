import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PinoLogger } from 'nestjs-pino';
import { AppEnv } from '../../infrastructure/config/env.schema';
import { ReviewOrchestratorService } from './review-orchestrator.service';

@Injectable()
export class ReviewWorkerRunner implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly config: ConfigService<AppEnv, true>,
    private readonly orchestrator: ReviewOrchestratorService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(ReviewWorkerRunner.name);
  }

  onModuleInit(): void {
    const enabled = this.config.get('WORKER_POLL_ENABLED', { infer: true });
    if (!enabled) {
      return;
    }
    const intervalMs =
      this.config.get('WORKER_POLL_INTERVAL_MS', { infer: true }) ?? 3000;

    this.timer = setInterval(() => {
      void this.tick();
    }, intervalMs);
    this.timer.unref();
    this.logger.info({ intervalMs }, 'Review worker polling started');
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private async tick(): Promise<void> {
    if (this.running) {
      return;
    }
    this.running = true;
    try {
      const workerId = `worker-${process.pid}`;
      const res = await this.orchestrator.processNextJob(workerId);
      if (res.processed) {
        this.logger.info(
          { jobId: res.job?.id, status: res.job?.status },
          'Processed review job',
        );
      }
    } catch (err) {
      this.logger.error({ err }, 'Unexpected worker poll error');
    } finally {
      this.running = false;
    }
  }
}

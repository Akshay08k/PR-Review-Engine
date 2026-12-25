import { ContextEngineService } from '../src/modules/context-engine/context-engine.service';
import { FeedbackLearningRepository } from '../src/modules/feedback-learning/feedback-learning.repository';
import {
  extractRuleKey,
  FeedbackLearningService,
} from '../src/modules/feedback-learning/feedback-learning.service';
import { PrIntegrationRepository } from '../src/modules/pr-integration/pr-integration.repository';

describe('Phase 10 — Feedback Learning Unit Tests', () => {
  it('extracts stable rule keys from finding IDs', () => {
    expect(extractRuleKey('det-log:src/a.ts:10')).toBe('det-log');
    expect(extractRuleKey('det-todo:src/b.ts:4')).toBe('det-todo');
    expect(extractRuleKey('det-check:test:jest')).toBe('det-check:test');
    expect(extractRuleKey('ai:sha1:0:src/c.ts')).toBe('ai');
  });

  it('prevents calibration from suppressing or downgrading protected safety rules', async () => {
    const service = new FeedbackLearningService(
      {} as FeedbackLearningRepository,
      {} as PrIntegrationRepository,
      {} as ContextEngineService,
    );

    await expect(
      service.applyCalibrationRule({
        repositoryId: 'repo-1',
        ruleKey: 'det-secret',
        action: 'suppress',
        reason: 'Attempt to silence secret check',
      }),
    ).rejects.toThrow(/Protected safety rule/);

    await expect(
      service.applyCalibrationRule({
        repositoryId: 'repo-1',
        ruleKey: 'det-check:test',
        action: 'downgrade_severity',
        reason: 'Attempt to downgrade test failures',
      }),
    ).rejects.toThrow(/Protected safety rule/);
  });
});

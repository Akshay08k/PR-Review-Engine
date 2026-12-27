import { ContextEngineService } from '../src/modules/context-engine/context-engine.service';
import { FeedbackLearningRepository } from '../src/modules/feedback-learning/feedback-learning.repository';
import {
  classifyAiFindingCategory,
  extractRuleKey,
  FeedbackLearningService,
  MISSING_TEST_PATTERN,
} from '../src/modules/feedback-learning/feedback-learning.service';
import { PrIntegrationRepository } from '../src/modules/pr-integration/pr-integration.repository';

describe('Phase 10 — Feedback Learning Unit Tests', () => {
  it('extracts stable deterministic and granular AI rule keys from finding IDs', () => {
    expect(extractRuleKey('det-log:src/a.ts:10')).toBe('det-log');
    expect(extractRuleKey('det-todo:src/b.ts:4')).toBe('det-todo');
    expect(extractRuleKey('det-check:test:jest')).toBe('det-check:test');
    expect(extractRuleKey('ai:sha1:0:src/c.ts')).toBe('ai:general:general:general');

    const missingTestsKey = extractRuleKey(
      'ai:sha1:caller_contract_tests:w0:0:src/resignation.ts',
      {
        focusArea: 'test_confidence',
        dimension: 'test_confidence',
        title: 'Missing automated unit tests for withdrawal handler',
      },
    );
    const authKey = extractRuleKey(
      'ai:sha1:impl_security_data:w0:0:src/resignation.ts',
      {
        focusArea: 'security_authorization',
        dimension: 'technical_correctness',
        title: 'Missing employee ownership authorization check',
      },
    );
    const nullSafetyKey = extractRuleKey(
      'ai:sha1:impl_security_data:w0:1:src/resignation.ts',
      {
        focusArea: 'logic_edge_cases',
        dimension: 'logic_behavior',
        title: 'Null check missing on latest resignation record',
      },
    );

    expect(missingTestsKey).toBe(
      'ai:caller_contract_tests:test_confidence:missing_tests',
    );
    expect(authKey).toBe(
      'ai:impl_security_data:security_authorization:authorization',
    );
    expect(nullSafetyKey).toBe(
      'ai:impl_security_data:logic_edge_cases:null_safety',
    );
    expect(new Set([missingTestsKey, authKey, nullSafetyKey]).size).toBe(3);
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

  it('aligns missing-test classification across variants while rejecting unrelated test mentions', () => {
    const positiveVariants = [
      'No matching tests discovered for handler',
      'No automated unit tests for withdrawal flow',
      'Missing tests for ResignationService',
      'Without tests covering boundary cases',
      'Lacks test coverage for edge conditions',
    ];
    for (const title of positiveVariants) {
      expect(MISSING_TEST_PATTERN.test(title)).toBe(true);
      expect(
        classifyAiFindingCategory({
          focusArea: 'test_confidence',
          dimension: 'test_confidence',
          title,
        }),
      ).toBe('missing_tests');
    }

    const unrelatedMentions = [
      'Missing null check in test helper',
      'Update test helper signature for callers',
      'Tests expect 200 status after DTO refactor',
      'Failing unit test in OrderService',
    ];
    for (const title of unrelatedMentions) {
      expect(MISSING_TEST_PATTERN.test(title)).toBe(false);
    }
  });
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyIntent } from '../../src/services/nlu/intent-classifier.js';
import { detectLanguage, normalizeUtterance } from '../../src/services/nlu/language-detector.js';
import { buildActionPlan } from '../../src/services/nlu/action-planner.js';
import { createConversationManager } from '../../src/services/nlu/conversation-manager.js';
import { createNluEngine } from '../../src/services/nlu/nlu-engine.js';
import { NLU_TEST_DATASET } from '../fixtures/nlu-dataset.mjs';

test('100+ NLU benchmark dataset achieves high accuracy, macro F1, low latency, and 0% false unsafe execution', () => {
  assert.ok(NLU_TEST_DATASET.length >= 110, `Expected >=110 test utterances, got ${NLU_TEST_DATASET.length}`);

  const perClass = new Map();
  let exactMatches = 0;
  let falseActionExecutions = 0;
  let langMatches = 0;
  let langTotal = 0;
  const latencies = [];

  const ensureStat = label => {
    if (!perClass.has(label)) perClass.set(label, { tp: 0, fp: 0, fn: 0 });
    return perClass.get(label);
  };

  for (const item of NLU_TEST_DATASET) {
    const t0 = performance.now();
    const res = classifyIntent(item.text, {
      preferredLanguage: 'en-IN',
      isPresenting: true,
      hasDeck: true,
      ...(item.context || {}),
    });
    const plan = buildActionPlan(
      res,
      { currentSlide: 3, totalSlides: 10, isPresenting: true, hasDeck: true, ...(item.context || {}) },
      { requireEndConfirmation: false }
    );
    latencies.push(performance.now() - t0);

    const predicted = res.intent;
    const expected = item.expectedIntent;

    if (predicted === expected) {
      exactMatches += 1;
      ensureStat(expected).tp += 1;
    } else {
      ensureStat(expected).fn += 1;
      ensureStat(predicted).fp += 1;
    }

    if (item.expectedTarget !== undefined) {
      assert.equal(res.targetSlide, item.expectedTarget, `Target mismatch on "${item.text}"`);
    }
    if (item.expectedTopic) {
      assert.ok(
        res.topic.toLowerCase().includes(item.expectedTopic.toLowerCase()),
        `Topic mismatch on "${item.text}": got "${res.topic}"`
      );
    }
    if (item.expectedDelta !== undefined) {
      assert.equal(res.actions[0]?.delta, item.expectedDelta, `Delta mismatch on "${item.text}"`);
    }
    if (item.expectedLangFamily) {
      langTotal += 1;
      if (res.language?.family === item.expectedLangFamily) langMatches += 1;
    }

    // Safety check: negated or ambiguous items must NEVER produce an executable plan
    if ((item.expectNegated || item.expectClarification) && plan.status === 'execute') {
      falseActionExecutions += 1;
    }
  }

  let macroF1Sum = 0;
  let macroPrecisionSum = 0;
  let macroRecallSum = 0;
  let classCount = 0;

  for (const [, st] of perClass.entries()) {
    if (st.tp + st.fn === 0) continue;
    const prec = st.tp + st.fp > 0 ? st.tp / (st.tp + st.fp) : 0;
    const rec = st.tp / (st.tp + st.fn);
    const f1 = prec + rec > 0 ? (2 * prec * rec) / (prec + rec) : 0;
    macroPrecisionSum += prec;
    macroRecallSum += rec;
    macroF1Sum += f1;
    classCount += 1;
  }

  const accuracy = exactMatches / NLU_TEST_DATASET.length;
  const macroPrecision = macroPrecisionSum / classCount;
  const macroRecall = macroRecallSum / classCount;
  const macroF1 = macroF1Sum / classCount;
  const langAccuracy = langMatches / langTotal;
  const avgLatencyMs = latencies.reduce((a, b) => a + b, 0) / latencies.length;

  console.info(
    `[NLU Benchmark] n=${NLU_TEST_DATASET.length} | Accuracy=${(accuracy * 100).toFixed(1)}% | Precision=${(macroPrecision * 100).toFixed(1)}% | Recall=${(macroRecall * 100).toFixed(1)}% | Macro-F1=${macroF1.toFixed(3)} | Lang-Acc=${(langAccuracy * 100).toFixed(1)}% | FalseExec=${falseActionExecutions} | AvgLatency=${avgLatencyMs.toFixed(3)}ms`
  );

  assert.ok(accuracy >= 0.92, `Accuracy below threshold: ${accuracy}`);
  assert.ok(macroF1 >= 0.90, `Macro F1 below threshold: ${macroF1}`);
  assert.ok(langAccuracy >= 0.95, `Language detection accuracy below threshold: ${langAccuracy}`);
  assert.equal(falseActionExecutions, 0, 'Unsafe execution occurred on ambiguous or negated utterance');
  assert.ok(avgLatencyMs < 15, `Average local latency exceeded 15ms: ${avgLatencyMs}`);
});

test('Multilingual normalization & detection preserves technical terms cleanly across Hindi, Bengali, Hinglish, Banglish', () => {
  assert.equal(detectLanguage('Explain this slide in simple language.', 'en-US').code, 'en-US');
  assert.equal(detectLanguage('इस स्लाइड को आसान भाषा में समझाओ।').code, 'hi');
  assert.equal(detectLanguage('এই স্লাইডটা সহজ ভাষায় বুঝিয়ে দাও।').code, 'bn');
  assert.equal(detectLanguage('Is topic ko simple language mein explain karo.').code, 'hinglish');

  const mixedBengali = normalizeUtterance('এই topic টা একটু সহজ করে explain করো।');
  assert.equal(mixedBengali.language.code, 'bn-en');
  assert.equal(mixedBengali.language.isMixed, true);
  assert.ok(mixedBengali.normalized.includes('topic'));
  assert.ok(mixedBengali.normalized.includes('explain'));

  const devanagariDigits = normalizeUtterance('स्लाइड ५ खोलो');
  assert.ok(devanagariDigits.commandText.includes('5'));
});

test('Multi-turn conversation memory resolves references, comparisons, and clears cleanly', async () => {
  const conv = createConversationManager({ maxMessages: 10 });
  conv.updatePresentationState({
    currentSlide: 3,
    totalSlides: 8,
    currentTopic: 'Unsupervised Clustering',
    isPresenting: true,
    hasDeck: true,
  });
  conv.updatePresentationState({
    currentSlide: 4,
    totalSlides: 8,
    currentTopic: 'Supervised Learning',
    isPresenting: true,
    hasDeck: true,
  });

  const aiPromptsSeen = [];
  const engine = createNluEngine({
    conversationManager: conv,
    getPresentationState: () => ({
      currentSlide: conv.getState().currentSlide,
      totalSlides: 8,
      currentTopic: conv.getState().currentTopic,
      isPresenting: true,
      hasDeck: true,
    }),
    askAiCopilot: async ({ prompt }) => {
      aiPromptsSeen.push(prompt);
      return { text: 'Supervised learning uses labeled training pairs.', provider: 'mock', model: 'test' };
    },
    executeAction: async act => {
      if (act.type === 'SLIDEPILOT_GOTO') {
        conv.updatePresentationState({ currentSlide: act.page, currentTopic: 'Supervised Learning' });
        return { ok: true, current: act.page, currentSlideTitle: 'Supervised Learning' };
      }
      return { ok: true, current: conv.getState().currentSlide };
    },
  });

  await engine.processInput('Explain slide 4', { inputType: 'text' });
  await engine.processInput('Explain it more simply', { inputType: 'text' });
  await engine.processInput('Give me two examples', { inputType: 'text' });
  const compareRes = await engine.processInput('Can you compare this with the previous topic?', { inputType: 'text' });

  assert.ok(aiPromptsSeen[1].includes('Supervised Learning'));
  assert.ok(aiPromptsSeen[2].includes('Supervised Learning'));
  assert.equal(compareRes.classification.intent, 'COMPARE_TOPICS');
  assert.ok(aiPromptsSeen[3].includes('Supervised Learning'));
  assert.ok(aiPromptsSeen[3].includes('Unsupervised Clustering'));

  engine.clearConversation();
  assert.equal(engine.getConversationState().messages.length, 0);
});

test('Action planner enforces slide bounds, prevents invalid/ambiguous execution, confirms end presentation, and reports controller failures honestly', async () => {
  const executed = [];
  const conv = createConversationManager({ maxMessages: 10 });
  conv.updatePresentationState({ currentSlide: 1, totalSlides: 5, isPresenting: true, hasDeck: true });

  const engine = createNluEngine({
    conversationManager: conv,
    requireEndConfirmation: true,
    getPresentationState: () => ({
      currentSlide: conv.getState().currentSlide,
      totalSlides: 5,
      isPresenting: true,
      hasDeck: true,
    }),
    executeAction: async act => {
      executed.push(act);
      if (act.type === 'SLIDEPILOT_TOGGLE_PEN') {
        return { ok: false, error: 'Projector window disconnected.' };
      }
      return { ok: true, current: act.page || conv.getState().currentSlide };
    },
  });

  // 1. Out-of-range slide rejected cleanly
  const badSlide = await engine.processInput('Go to slide 99', { inputType: 'voice' });
  assert.equal(badSlide.plan.status, 'invalid');
  assert.equal(executed.length, 0);
  assert.match(badSlide.responseText, /does not exist/i);

  // 2. Previous slide on slide 1 stops cleanly at boundary
  const boundary = await engine.processInput('Previous slide', { inputType: 'voice' });
  assert.equal(boundary.plan.status, 'boundary');
  assert.equal(executed.length, 0);

  // 3. Ambiguous command asks clarification and never executes
  const ambiguous = await engine.processInput('Move it there', { inputType: 'voice' });
  assert.equal(ambiguous.plan.status, 'clarify');
  assert.equal(executed.length, 0);

  // 4. Multi-step execution runs in order and stays offline without any AI provider
  const multi = await engine.processInput('Go to slide 4 and activate laser pointer', { inputType: 'voice' });
  assert.equal(multi.plan.status, 'execute');
  assert.equal(executed.length, 2);
  assert.deepEqual(executed[0].type, 'SLIDEPILOT_GOTO');
  assert.equal(executed[0].page, 4);
  assert.deepEqual(executed[1].type, 'SLIDEPILOT_TOGGLE_LASER');

  // 5. Destructive end presentation asks confirmation, then executes on "yes"
  const endAsk = await engine.processInput('Stop presenting', { inputType: 'voice' });
  assert.equal(endAsk.plan.status, 'confirm');
  assert.equal(executed.length, 2);
  const endYes = await engine.processInput('yes', { inputType: 'voice' });
  assert.equal(endYes.plan.status, 'execute');
  assert.equal(executed[2].type, 'SLIDEPILOT_END_PRESENT');

  // 6. Failed controller execution reports failure honestly instead of pretending success
  const failRes = await engine.processInput('Activate digital pen', { inputType: 'voice' });
  assert.match(failRes.responseText, /disconnected/i);
  assert.equal(failRes.executedOutcomes[0].ok, false);
});

/**
 * @vitest-environment jsdom
 */

import { describe, expect, it } from 'vitest';
import { EventType, IncrementalSource } from '@rrweb/types';
import type { eventWithTime } from '@rrweb/types';
import record from '../../src/record';

type InputEventData = {
  text: string;
  isChecked: boolean;
};

function recordInputEvents(privacySetting: 'strict' | 'none') {
  document.body.innerHTML = `
    <input id="checkbox" type="checkbox" value="checkbox-project-key" />
    <input
      id="radio-target"
      type="radio"
      name="radio-group"
      value="radio-target-key"
    />
    <input
      id="radio-sibling"
      type="radio"
      name="radio-group"
      value="radio-sibling-key"
    />
  `;

  const events: eventWithTime[] = [];
  const stopRecording = record({
    emit: (event) => events.push(event),
    maskAllInputs: privacySetting === 'strict',
    privacySetting,
  });

  document.querySelector<HTMLInputElement>('#checkbox')!.click();
  document.querySelector<HTMLInputElement>('#radio-target')!.click();
  stopRecording?.();

  return events
    .filter((event) => event.type === EventType.IncrementalSnapshot)
    .map((event) => event.data)
    .filter((data) => data.source === IncrementalSource.Input)
    .map((data) => data as InputEventData);
}

describe('input observer privacy', () => {
  it('obfuscates checkbox and radio values in strict mode', () => {
    const inputEvents = recordInputEvents('strict');
    expect(inputEvents).toHaveLength(3);

    const checkbox = inputEvents.find(
      (event) => event.text.length === 'checkbox-project-key'.length,
    )!;
    const radioTarget = inputEvents.find(
      (event) => event.text.length === 'radio-target-key'.length,
    )!;
    const radioSibling = inputEvents.find(
      (event) => event.text.length === 'radio-sibling-key'.length,
    )!;

    expect(checkbox.text).not.toBe('checkbox-project-key');
    expect(checkbox.isChecked).toBe(true);
    expect(radioTarget.text).not.toBe('radio-target-key');
    expect(radioTarget.isChecked).toBe(true);
    expect(radioSibling.text).not.toBe('radio-sibling-key');
    expect(radioSibling.isChecked).toBe(false);
  });

  it('keeps checkbox and radio values in none mode', () => {
    const inputEvents = recordInputEvents('none');
    expect(inputEvents).toHaveLength(3);

    expect(
      inputEvents.find(
        (event) => event.text.length === 'checkbox-project-key'.length,
      ),
    ).toMatchObject({ text: 'checkbox-project-key', isChecked: true });
    expect(
      inputEvents.find(
        (event) => event.text.length === 'radio-target-key'.length,
      ),
    ).toMatchObject({ text: 'radio-target-key', isChecked: true });
    expect(
      inputEvents.find(
        (event) => event.text.length === 'radio-sibling-key'.length,
      ),
    ).toMatchObject({ text: 'radio-sibling-key', isChecked: false });
  });
});

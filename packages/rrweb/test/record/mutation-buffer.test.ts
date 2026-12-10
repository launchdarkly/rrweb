/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Mirror, snapshot } from 'rrweb-snapshot';
import type {
  IsRecordableAttributeFn,
  PrivacySettingOption,
} from 'rrweb-snapshot';
import MutationBuffer from '../../src/record/mutation';
import type { MutationBufferParam } from '../../src/types';

function createBuffer(
  doc: Document,
  mirror: Mirror,
  mutationCb: (p: unknown) => void = () => undefined,
  privacySetting: PrivacySettingOption = 'default',
  isRecordableAttribute?: IsRecordableAttributeFn,
): MutationBuffer {
  const buffer = new MutationBuffer();
  const noopManager = {
    addShadowRoot: vi.fn(),
    removeShadowRootsIn: vi.fn(),
    reset: vi.fn(),
  };
  buffer.init({
    mutationCb: mutationCb as never,
    blockClass: 'rr-block',
    blockSelector: null,
    unblockSelector: null,
    maskAllText: false,
    maskTextClass: 'rr-mask',
    unmaskTextClass: null,
    maskTextSelector: null,
    unmaskTextSelector: null,
    inlineStylesheet: true,
    maskInputOptions: {},
    maskAttributeFn: undefined,
    maskTextFn: undefined,
    maskInputFn: undefined,
    keepIframeSrcFn: () => false,
    recordCanvas: false,
    inlineImages: false,
    privacySetting,
    isRecordableAttribute,
    slimDOMOptions: {},
    dataURLOptions: {},
    doc,
    mirror,
    iframeManager: {
      addIframe: vi.fn(),
      attachIframe: vi.fn(),
    },
    stylesheetManager: {
      trackLinkElement: vi.fn(),
      attachLinkElement: vi.fn(),
    },
    shadowDomManager: noopManager,
    canvasManager: {
      addWindow: vi.fn(),
      freeze: vi.fn(),
      unfreeze: vi.fn(),
      lock: vi.fn(),
      unlock: vi.fn(),
      reset: vi.fn(),
      addShadowRoot: vi.fn(),
      resetShadowRoots: vi.fn(),
    },
    processedNodeManager: {
      inOtherBuffer: () => false,
      add: () => undefined,
    },
    ignoreCSSAttributes: new Set<string>(),
  } as unknown as MutationBufferParam);
  return buffer;
}

function childListMutation(
  target: Node,
  added: Node[] = [],
  removed: Node[] = [],
): MutationRecord {
  return {
    type: 'childList',
    target,
    addedNodes: added as unknown as NodeList,
    removedNodes: removed as unknown as NodeList,
    previousSibling: null,
    nextSibling: null,
    attributeName: null,
    attributeNamespace: null,
    oldValue: null,
  } as unknown as MutationRecord;
}

function recordAttributeMutation(
  doc: Document,
  target: Element,
  attributeName: string,
  value: string,
  options: {
    privacySetting?: PrivacySettingOption;
    isRecordableAttribute?: IsRecordableAttributeFn;
  } = {},
): unknown {
  const privacySetting = options.privacySetting ?? 'strict';
  const mirror = new Mirror();
  snapshot(doc, {
    mirror,
    privacySetting,
    isRecordableAttribute: options.isRecordableAttribute,
  });
  const emitted: unknown[] = [];
  const buffer = createBuffer(
    doc,
    mirror,
    (payload) => emitted.push(payload),
    privacySetting,
    options.isRecordableAttribute,
  );
  const oldValue = target.getAttribute(attributeName);
  target.setAttribute(attributeName, value);
  buffer.processMutations([
    {
      type: 'attributes',
      target,
      addedNodes: [] as unknown as NodeList,
      removedNodes: [] as unknown as NodeList,
      previousSibling: null,
      nextSibling: null,
      attributeName,
      attributeNamespace: null,
      oldValue,
    } as unknown as MutationRecord,
  ] as unknown as Parameters<typeof buffer.processMutations>[0]);
  const payload = emitted[0] as {
    attributes: { attributes: Record<string, unknown> }[];
  };
  return payload.attributes[0]?.attributes[attributeName];
}

/** Stencil-like dropdown: host + light-DOM slotted header + shadow tree w/ named slot. */
function createDropdown(doc: Document): {
  host: HTMLElement;
  header: HTMLElement;
  slot: HTMLSlotElement;
} {
  const host = doc.createElement('test-dropdown');
  const header = doc.createElement('span');
  header.setAttribute('slot', 'dropdown-head');
  header.textContent = 'Dropdown header';
  host.appendChild(header);
  const shadowRoot = host.attachShadow({ mode: 'open' });
  const slot = doc.createElement('slot');
  slot.setAttribute('name', 'dropdown-head');
  shadowRoot.appendChild(slot);
  return { host, header, slot };
}

describe('MutationBuffer shadow DOM mirror cleanup (regression)', () => {
  let doc: Document;
  let mirror: Mirror;

  beforeEach(() => {
    doc = document.implementation.createHTMLDocument();
    doc.body.innerHTML = '';
    mirror = new Mirror();
    snapshot(doc, { mirror });
  });

  it('Test A: removes host with open shadow root from the mirror', () => {
    const buffer = createBuffer(doc, mirror);
    const { host, header, slot } = createDropdown(doc);
    doc.body.appendChild(host);
    buffer.processMutations([childListMutation(doc.body, [host])]);

    const hostId = mirror.getId(host);
    const headerId = mirror.getId(header);
    const slotId = mirror.getId(slot);
    expect(hostId).toBeGreaterThan(0);
    expect(headerId).toBeGreaterThan(0);
    expect(slotId).toBeGreaterThan(0);

    host.remove();
    buffer.processMutations([childListMutation(doc.body, [], [host])]);

    expect(mirror.getNode(hostId)).toBeNull();
    expect(mirror.getNode(headerId)).toBeNull();
    expect(mirror.getNode(slotId)).toBeNull();
  });

  it('Test B: named slot does not remain tracked after host removal', () => {
    const buffer = createBuffer(doc, mirror);
    const { host, slot } = createDropdown(doc);
    doc.body.appendChild(host);
    buffer.processMutations([childListMutation(doc.body, [host])]);
    const slotId = mirror.getId(slot);
    expect(slotId).toBeGreaterThan(0);

    host.remove();
    buffer.processMutations([childListMutation(doc.body, [], [host])]);

    expect(mirror.has(slotId)).toBe(false);
  });

  it('Test C: nested shadow roots are released recursively', () => {
    const buffer = createBuffer(doc, mirror);
    const { host } = createDropdown(doc);
    const nestedHost = doc.createElement('inner-box');
    const nestedShadow = nestedHost.attachShadow({ mode: 'open' });
    const nestedChild = doc.createElement('b');
    nestedChild.textContent = 'nested';
    nestedShadow.appendChild(nestedChild);
    host.shadowRoot!.appendChild(nestedHost);
    doc.body.appendChild(host);
    buffer.processMutations([childListMutation(doc.body, [host])]);

    const nestedHostId = mirror.getId(nestedHost);
    const nestedChildId = mirror.getId(nestedChild);
    expect(nestedHostId).toBeGreaterThan(0);
    expect(nestedChildId).toBeGreaterThan(0);

    host.remove();
    buffer.processMutations([childListMutation(doc.body, [], [host])]);

    expect(mirror.getNode(nestedHostId)).toBeNull();
    expect(mirror.getNode(nestedChildId)).toBeNull();
  });

  it('Test D: repeated create/remove cycles do not grow the mirror', () => {
    const buffer = createBuffer(doc, mirror);
    const baseline = mirror.getIds().length;
    for (let i = 0; i < 20; i++) {
      const { host } = createDropdown(doc);
      doc.body.appendChild(host);
      buffer.processMutations([childListMutation(doc.body, [host])]);
      host.remove();
      buffer.processMutations([childListMutation(doc.body, [], [host])]);
    }
    expect(mirror.getIds().length).toBe(baseline);
  });

  it('Test E: moving a host preserves its mirror entry', () => {
    const buffer = createBuffer(doc, mirror);
    const { host, slot } = createDropdown(doc);
    const other = doc.createElement('div');
    doc.body.appendChild(other);
    doc.body.appendChild(host);
    buffer.processMutations([
      childListMutation(doc.body, [other]),
      childListMutation(doc.body, [host]),
    ]);
    const hostId = mirror.getId(host);
    const slotId = mirror.getId(slot);

    // move host under `other`
    other.appendChild(host);
    buffer.processMutations([
      childListMutation(doc.body, [], [host]),
      childListMutation(other, [host]),
    ]);

    expect(mirror.getId(host)).toBe(hostId);
    expect(mirror.getNode(hostId)).toBe(host);
    expect(mirror.getNode(slotId)).toBe(slot);
  });

  it('Test F: removals queued while frozen are released after unfreeze', () => {
    const buffer = createBuffer(doc, mirror);
    const { host, slot } = createDropdown(doc);
    doc.body.appendChild(host);
    buffer.processMutations([childListMutation(doc.body, [host])]);
    const hostId = mirror.getId(host);
    const slotId = mirror.getId(slot);

    buffer.freeze();
    host.remove();
    buffer.processMutations([childListMutation(doc.body, [], [host])]);
    // frozen: mirror still holds the detached subtree (pending)
    expect(mirror.getNode(hostId)).toBe(host);

    buffer.unfreeze();
    expect(mirror.getNode(hostId)).toBeNull();
    expect(mirror.getNode(slotId)).toBeNull();
  });
});

describe('MutationBuffer style diff under a strict CSP', () => {
  it('detects removed style properties when setAttribute("style") is blocked', () => {
    const doc = document.implementation.createHTMLDocument();
    const mirror = new Mirror();
    const target = doc.createElement('div');
    // enough remaining declarations that the compact style diff is shorter than the
    // full attribute string, otherwise emit() falls back to the plain string
    target.style.cssText =
      'color: red; background-color: blue; border-top-color: green; display: none;';
    doc.body.appendChild(target);
    snapshot(doc, { mirror });

    const emitted: unknown[] = [];
    const buffer = createBuffer(doc, mirror, (payload) =>
      emitted.push(payload),
    );

    // emulate `style-src-attr 'none'`: the browser silently drops style attributes set via
    // setAttribute, while CSSOM (element.style) stays allowed
    const originalSetAttribute = Element.prototype.setAttribute;
    const spy = vi
      .spyOn(Element.prototype, 'setAttribute')
      .mockImplementation(function (
        this: Element,
        name: string,
        value: string,
      ) {
        if (name.toLowerCase() === 'style') return;
        originalSetAttribute.call(this, name, value);
      });
    try {
      const oldValue = target.getAttribute('style');
      target.style.removeProperty('display');
      buffer.processMutations([
        {
          type: 'attributes',
          target,
          addedNodes: [] as unknown as NodeList,
          removedNodes: [] as unknown as NodeList,
          previousSibling: null,
          nextSibling: null,
          attributeName: 'style',
          attributeNamespace: null,
          oldValue,
        } as unknown as MutationRecord,
      ]);
    } finally {
      spy.mockRestore();
    }

    expect(emitted).toHaveLength(1);
    const { attributes } = emitted[0] as {
      attributes: {
        id: number;
        attributes: { style: Record<string, unknown> };
      }[];
    };
    expect(attributes).toHaveLength(1);
    expect(attributes[0].id).toBe(mirror.getId(target));
    expect(attributes[0].attributes.style).toEqual({ display: false });
  });
});

describe('MutationBuffer strict identifier attribute privacy', () => {
  const scenarios: {
    description: string;
    tagName: string;
    attributeName: string;
    value: string;
    expected: 'obfuscated' | 'raw' | 'password-masked';
    inputType?: string;
    namespace?: string;
    recordElement?: boolean;
    isRecordableAttribute?: IsRecordableAttributeFn;
  }[] = [
    ...['id', 'name', 'for', 'form', 'list', 'headers'].map(
      (attributeName) => ({
        description: `${attributeName} identifiers`,
        tagName: 'div',
        attributeName,
        value: 'project-flag-key',
        expected: 'obfuscated' as const,
      }),
    ),
    {
      description: 'data attributes',
      tagName: 'div',
      attributeName: 'data-project-key',
      value: 'project-flag-key',
      expected: 'obfuscated',
    },
    ...[
      { tagName: 'div', inputType: undefined },
      { tagName: 'option', inputType: undefined },
      { tagName: 'input', inputType: 'checkbox' },
      { tagName: 'input', inputType: 'radio' },
      { tagName: 'input', inputType: 'hidden' },
      { tagName: 'textarea', inputType: undefined },
      { tagName: 'select', inputType: undefined },
    ].map(({ tagName, inputType }) => ({
      description: `value on ${inputType ?? tagName}`,
      tagName,
      attributeName: 'value',
      value: 'project-flag-key',
      expected: 'obfuscated' as const,
      inputType,
    })),
    {
      description: 'empty values',
      tagName: 'div',
      attributeName: 'data-empty',
      value: '',
      expected: 'raw',
    },
    ...['true', 'false', '-42', '-42.5'].map((value) => ({
      description: `boolean or numeric value ${value}`,
      tagName: 'div',
      attributeName: 'data-value',
      value,
      expected: 'raw' as const,
    })),
    {
      description: 'data-hl-record',
      tagName: 'div',
      attributeName: 'data-hl-record',
      value: 'record',
      expected: 'raw',
    },
    {
      description: 'data-rr attributes',
      tagName: 'div',
      attributeName: 'data-rr-session',
      value: 'session-key',
      expected: 'raw',
    },
    {
      description: 'elements with data-hl-record',
      tagName: 'div',
      attributeName: 'id',
      value: 'project-flag-key',
      expected: 'raw',
      recordElement: true,
    },
    {
      description: 'SVG ids',
      tagName: 'symbol',
      attributeName: 'id',
      value: 'svg-symbol-key',
      expected: 'raw',
      namespace: 'http://www.w3.org/2000/svg',
    },
    {
      description: 'callback-approved attributes',
      tagName: 'div',
      attributeName: 'id',
      value: 'approved-key',
      expected: 'raw',
      isRecordableAttribute: () => true,
    },
    {
      description: 'throwing callbacks',
      tagName: 'div',
      attributeName: 'id',
      value: 'project-flag-key',
      expected: 'obfuscated',
      isRecordableAttribute: () => {
        throw new Error('callback failure');
      },
    },
    {
      description: 'button input values',
      tagName: 'input',
      inputType: 'button',
      attributeName: 'value',
      value: 'button-label',
      expected: 'raw',
    },
    {
      description: 'text input values',
      tagName: 'input',
      inputType: 'text',
      attributeName: 'value',
      value: 'text-value',
      expected: 'raw',
    },
    {
      description: 'search input values',
      tagName: 'input',
      inputType: 'search',
      attributeName: 'value',
      value: 'search-value',
      expected: 'raw',
    },
    {
      description: 'password input values',
      tagName: 'input',
      inputType: 'password',
      attributeName: 'value',
      value: 'password-value',
      expected: 'password-masked',
    },
    ...['aria-label', 'title', 'alt', 'placeholder', 'label'].map(
      (attributeName) => ({
        description: `${attributeName} attributes`,
        tagName: 'div',
        attributeName,
        value: 'attribute-value',
        expected: 'raw' as const,
      }),
    ),
  ];

  it.each(scenarios)('$description', (scenario) => {
    const doc = document.implementation.createHTMLDocument();
    const element = scenario.namespace
      ? doc.createElementNS(scenario.namespace, scenario.tagName)
      : doc.createElement(scenario.tagName);
    if (scenario.inputType) {
      (element as HTMLInputElement).type = scenario.inputType;
    }
    if (scenario.recordElement) {
      element.setAttribute('data-hl-record', 'record');
    }
    element.setAttribute(scenario.attributeName, 'previous-value');
    doc.body.append(element);

    const recordedValue = recordAttributeMutation(
      doc,
      element,
      scenario.attributeName,
      scenario.value,
      { isRecordableAttribute: scenario.isRecordableAttribute },
    );

    if (scenario.expected === 'obfuscated') {
      expect(recordedValue).not.toBe(scenario.value);
    } else if (scenario.expected === 'password-masked') {
      expect(recordedValue).toBe('*'.repeat(scenario.value.length));
    } else {
      expect(recordedValue).toBe(scenario.value);
    }
  });

  it('preserves meta name values in strict mutation records', () => {
    const doc = document.implementation.createHTMLDocument();
    const meta = doc.createElement('meta');
    meta.name = 'csrf-token';
    doc.head.append(meta);

    expect(recordAttributeMutation(doc, meta, 'name', 'viewport')).toBe(
      'viewport',
    );
  });

  it('preserves slot name values in strict mutation records', () => {
    const doc = document.implementation.createHTMLDocument();
    const slot = doc.createElement('slot');
    slot.name = 'x';
    doc.body.append(slot);

    expect(recordAttributeMutation(doc, slot, 'name', 'slot-name')).toBe(
      'slot-name',
    );
  });

  it('preserves identifier values when privacy is default or none', () => {
    for (const privacySetting of ['default', 'none'] as const) {
      const doc = document.implementation.createHTMLDocument();
      const element = doc.createElement('div');
      element.setAttribute('id', 'previous-id');
      element.setAttribute('data-project-key', 'previous-key');
      element.setAttribute('value', 'previous-value');
      doc.body.append(element);

      expect(
        recordAttributeMutation(doc, element, 'id', 'project-flag-key', {
          privacySetting,
        }),
      ).toBe('project-flag-key');
      expect(
        recordAttributeMutation(
          doc,
          element,
          'data-project-key',
          'project-flag-key',
          { privacySetting },
        ),
      ).toBe('project-flag-key');
      expect(
        recordAttributeMutation(doc, element, 'value', 'project-flag-key', {
          privacySetting,
        }),
      ).toBe('project-flag-key');

      const checkbox = doc.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.setAttribute('value', 'previous-checkbox-value');
      doc.body.append(checkbox);
      expect(
        recordAttributeMutation(doc, checkbox, 'value', 'checkbox-value', {
          privacySetting,
        }),
      ).toBe('checkbox-value');
    }
  });
});

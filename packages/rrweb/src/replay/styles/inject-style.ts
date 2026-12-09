const rules: (blockClass: string) => string[] = (blockClass: string) => [
  'noscript { display: none !important; }',
  // Mobile text inflation can change the recorded layout. Later unlayered html rules can override this declaration. Normal declarations inside a cascade layer have lower priority.
  'html { -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }',
  `.${blockClass} { background: currentColor; border-radius: 5px; }`,
  `.${blockClass}:hover::after {content: 'Redacted'; color: white; background: black; text-align: center; width: 100%; display: block;}`,
];

export default rules;

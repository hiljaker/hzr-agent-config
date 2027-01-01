/**
 * Minimal JSONC parser that tracks source offsets so one member can be removed
 * without rewriting comments or unrelated formatting.
 */
export function parseJsonc(text) {
  const length = text.length;
  let index = 0;

  function skipTrivia() {
    while (index < length) {
      const char = text[index];
      if (char === ' ' || char === '\t' || char === '\n' || char === '\r') {
        index += 1;
        continue;
      }
      if (char === '/' && text[index + 1] === '/') {
        index += 2;
        while (index < length && text[index] !== '\n') index += 1;
        continue;
      }
      if (char === '/' && text[index + 1] === '*') {
        index += 2;
        while (index < length && !(text[index] === '*' && text[index + 1] === '/')) index += 1;
        index += 2;
        continue;
      }
      break;
    }
  }

  function parseString() {
    const start = index;
    index += 1;
    while (index < length) {
      const char = text[index];
      if (char === '\\') {
        index += 2;
        continue;
      }
      if (char === '"') {
        index += 1;
        break;
      }
      index += 1;
    }
    const raw = text.slice(start, index);
    let value;
    try {
      value = JSON.parse(raw);
    } catch {
      value = raw.slice(1, -1);
    }
    return { type: 'string', value, start, end: index };
  }

  function parseObject() {
    const start = index;
    index += 1;
    const members = [];
    while (index < length) {
      skipTrivia();
      if (text[index] === '}') {
        index += 1;
        return { type: 'object', members, start, end: index };
      }
      if (text[index] !== '"') {
        throw new Error(`Expected object key at offset ${index}`);
      }
      const keyNode = parseString();
      skipTrivia();
      if (text[index] !== ':') {
        throw new Error(`Expected ":" at offset ${index}`);
      }
      index += 1;
      const value = parseValue();
      const member = {
        key: keyNode.value,
        keyStart: keyNode.start,
        keyEnd: keyNode.end,
        value,
        memberStart: keyNode.start,
        memberEnd: value.end,
        comma: null,
      };
      skipTrivia();
      if (text[index] === ',') {
        member.comma = index;
        index += 1;
      }
      members.push(member);
    }
    throw new Error('Unterminated object');
  }

  function parseArray() {
    const start = index;
    index += 1;
    const elements = [];
    while (index < length) {
      skipTrivia();
      if (text[index] === ']') {
        index += 1;
        return { type: 'array', elements, start, end: index };
      }
      elements.push(parseValue());
      skipTrivia();
      if (text[index] === ',') index += 1;
    }
    throw new Error('Unterminated array');
  }

  function parsePrimitive() {
    const start = index;
    while (index < length && !/[\s,\]}/]/.test(text[index])) index += 1;
    const raw = text.slice(start, index);
    if (!raw) throw new Error(`Unexpected token at offset ${index}`);
    let value;
    if (raw === 'true') value = true;
    else if (raw === 'false') value = false;
    else if (raw === 'null') value = null;
    else value = Number(raw);
    return { type: 'literal', value, start, end: index };
  }

  function parseValue() {
    skipTrivia();
    if (index >= length) throw new Error('Unexpected end of JSONC');
    const char = text[index];
    if (char === '{') return parseObject();
    if (char === '[') return parseArray();
    if (char === '"') return parseString();
    return parsePrimitive();
  }

  const root = parseValue();
  skipTrivia();
  if (index < length) throw new Error(`Trailing data at offset ${index}`);
  return root;
}

function findMember(objectNode, key) {
  if (!objectNode || objectNode.type !== 'object') return null;
  for (let i = objectNode.members.length - 1; i >= 0; i -= 1) {
    if (objectNode.members[i].key === key) return objectNode.members[i];
  }
  return null;
}

export function getPathNode(root, keys) {
  let node = root;
  for (const key of keys) {
    const member = findMember(node, key);
    if (!member) return null;
    node = member.value;
  }
  return node;
}

export function hasJsonProperty(text, keys) {
  const root = parseJsonc(text);
  return Boolean(getPathNode(root, keys));
}

function lineIndentStart(text, index) {
  let position = index;
  while (position > 0 && (text[position - 1] === ' ' || text[position - 1] === '\t')) {
    position -= 1;
  }
  if (position > 0 && (text[position - 1] === '\n' || text[position - 1] === '\r')) {
    return position;
  }
  return index;
}

/**
 * Remove one object member at the given path. Returns { changed, text }.
 * Throws when the document cannot be parsed as JSONC.
 */
export function removeJsonProperty(text, keys) {
  if (keys.length === 0) throw new Error('Path kosong.');
  const root = parseJsonc(text);
  let parent = root;
  for (const key of keys.slice(0, -1)) {
    const member = findMember(parent, key);
    if (!member) return { changed: false, text };
    parent = member.value;
  }
  if (!parent || parent.type !== 'object') return { changed: false, text };
  const targetKey = keys[keys.length - 1];
  let memberIndex = -1;
  for (let i = parent.members.length - 1; i >= 0; i -= 1) {
    if (parent.members[i].key === targetKey) {
      memberIndex = i;
      break;
    }
  }
  if (memberIndex === -1) return { changed: false, text };

  const member = parent.members[memberIndex];
  let removeStart;
  let removeEnd;

  if (member.comma !== null) {
    removeStart = lineIndentStart(text, member.memberStart);
    removeEnd = member.comma + 1;
    while (removeEnd < text.length && (text[removeEnd] === ' ' || text[removeEnd] === '\t')) {
      removeEnd += 1;
    }
    if (text[removeEnd] === '\r') removeEnd += 1;
    if (text[removeEnd] === '\n') removeEnd += 1;
  } else if (memberIndex > 0) {
    const previous = parent.members[memberIndex - 1];
    removeStart = previous.comma;
    removeEnd = member.memberEnd;
  } else {
    removeStart = lineIndentStart(text, member.memberStart);
    removeEnd = member.memberEnd;
  }

  const updated = `${text.slice(0, removeStart)}${text.slice(removeEnd)}`;
  return { changed: true, text: updated };
}

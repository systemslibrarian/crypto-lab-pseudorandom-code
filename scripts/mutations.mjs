/**
 * The mutation ledger: every mutation as a CONCRETE PATCH, never as a sentence
 * describing an edit.
 *
 * §4.1c of audits/_MASTER-TEMPLATE.md. A sentence describing a mutation cannot
 * be replayed, and a paragraph describing a run is the author's side of the
 * claim rather than the run's. So each entry below names a file, an anchor
 * that must occur EXACTLY ONCE in it, and the replacement — and
 * `scripts/mutation.mjs` applies them, builds, runs the owning command, and
 * writes what it observed.
 *
 * The nine numbered mutations are the ones the build brief requires. Two more
 * are here because the brief's own standards demand them: one degrades a
 * colour token the accessibility gate owns (a gate is worth what a mutation
 * proves), and one deletes the negative-claim sentence (§4.1d: delete the
 * text and assertion 3 must fail, or the negative-claim test is decorative).
 */

/**
 * Commands a mutation can be judged by. Each is run clean first, in the same
 * run. `browser: true` marks the ones that need this lab's Playwright port, so
 * the runner can wait for it rather than reading a collision as a result.
 */
export const COMMANDS = {
  unit: { cmd: 'npx', args: ['vitest', 'run'], label: 'npm test (Vitest)', browser: false },
  challengeUnit: {
    cmd: 'npx',
    args: ['vitest', 'run', 'src/challenge/prc-game.test.ts'],
    label: 'Challenge contract unit suite',
    browser: false,
  },
  claims: {
    cmd: 'npx',
    args: ['playwright', 'test', '--project=claims'],
    label: 'claims suite',
    browser: true,
  },
  a11y: {
    cmd: 'npx',
    args: ['playwright', 'test', '--project=a11y'],
    label: 'accessibility gate',
    browser: true,
  },
};

export const MUTATIONS = [
  {
    id: 1,
    title: 's_i is sampled with weight t instead of t - 1',
    why:
      'The construction appends the sum of t - 1 rows of G0 and then gives the check a unit column ' +
      'of its own, for a row weight of t. Sampling t of them makes the sparse vector and the parity ' +
      'check disagree about which rows were summed.',
    owner: 'unit',
    expect: 'killed',
    patches: [
      {
        file: 'src/prc/keygen.ts',
        anchor: 'const s = sampleDistinct(k, t - 1, pool, stream);',
        replace: 'const s = sampleDistinct(k, t, pool, stream);',
      },
    ],
  },
  {
    id: 2,
    title: "the unit entry of P's row is omitted, so P G != 0",
    why:
      'Without its own column, a check sums the s_i rows of G0 and stops — which is the appended row ' +
      'itself, not zero. This is the one line that makes P G = 0 rather than P G = (the appended row).',
    owner: 'unit',
    expect: 'killed',
    patches: [
      {
        file: 'src/prc/keygen.ts',
        anchor: 'P[pBase + t - 1] = appended;',
        replace: 'P[pBase + t - 1] = P[pBase];',
      },
    ],
  },
  {
    id: 3,
    title: "the permutation is applied to G's rows but not to P's columns",
    why:
      'Permuting the positions has to move the rows of G and the columns of P together. Moving only ' +
      'the rows leaves every check pointing at whatever landed in its old slots.',
    owner: 'unit',
    expect: 'killed',
    patches: [
      {
        file: 'src/prc/keygen.ts',
        anchor: 'P[pBase + a] = perm[info];',
        replace: 'P[pBase + a] = info;',
      },
      {
        file: 'src/prc/keygen.ts',
        anchor: 'P[pBase + t - 1] = appended;',
        replace: 'P[pBase + t - 1] = k + i;',
      },
    ],
  },
  {
    id: 4,
    title: 'the pad z is left out of decoding',
    why:
      'Decode computes wt(P (x + z)). Drop z and the all-zero string decodes for every key — which is ' +
      'exactly the hole Christ & Gunn added the pad to close.',
    owner: 'unit',
    expect: 'killed',
    patches: [
      // The pad is replaced by an all-zero one rather than deleted from the
      // XOR: dropping the term outright leaves `z` destructured and unused,
      // which `noUnusedLocals` turns into a compile error — and a mutation
      // that does not build proves nothing, because the suite then runs
      // against the previous bundle.
      {
        file: 'src/prc/code.ts',
        anchor: '  const { P, t, r, z } = sk;\n  let unsatisfied = 0;',
        replace:
          '  const { P, t, r } = sk;\n' +
          '  const z = new Uint32Array((sk.n + 31) >>> 5);\n' +
          '  let unsatisfied = 0;',
      },
    ],
  },
  {
    id: 5,
    title: 'the acceptance threshold uses r^(-1/2) instead of r^(-1/4)',
    why:
      'Lemma 4 of 2024/235 fixes zeta at r^(-1/4). r^(-1/2) moves the line from 0.375 r to 0.484 r, ' +
      'which is close enough to r/2 that random strings start decoding.',
    owner: 'unit',
    expect: 'killed',
    patches: [
      {
        file: 'src/prc/params.ts',
        anchor: 'return (0.5 - Math.pow(r, -0.25)) * r;',
        replace: 'return (0.5 - Math.pow(r, -0.5)) * r;',
      },
    ],
  },
  {
    id: 6,
    title: 'the distinguisher reads the secret key',
    why:
      'Invariant 2: exhibit 5 is given (G, z) and the string only. The patch widens the signature to ' +
      'accept P and pairs positions that share a parity check — read from the SECRET key — instead of ' +
      'positions carrying identical rows of G. The claims suite re-derives that panel from the public ' +
      'half alone, so a panel that started consulting P would have to coincide with it.',
    owner: 'claims',
    expect: 'killed',
    patches: [
      {
        file: 'src/prc/weak.ts',
        anchor:
          'export function findRepeatedRows(pk: PublicKey): RepeatedRows {\n  const { n, G, wordsPerRow } = pk;',
        replace:
          'export function findRepeatedRows(pk: PublicKey & { P?: Int32Array; t?: number }): RepeatedRows {\n' +
          '  if (pk.P !== undefined && pk.t !== undefined) {\n' +
          '    const pairs: number[] = [];\n' +
          '    for (let i = 0; i + 1 < pk.P.length; i += pk.t) pairs.push(pk.P[i], pk.P[i + 1]);\n' +
          '    const flat = Int32Array.from(pairs);\n' +
          '    return { groups: [], pairs: flat, comparisons: flat.length / 2, distinctRows: pk.n };\n' +
          '  }\n' +
          '  const { n, G, wordsPerRow } = pk;',
      },
      {
        file: 'src/ui/weakPanel.ts',
        anchor: 'const repeated = findRepeatedRows(key.pk);',
        replace: 'const repeated = findRepeatedRows({ ...key.pk, P: key.sk.P, t: key.sk.t });',
      },
    ],
  },
  {
    id: 7,
    title: "the distinguisher's verdict is set when comparisons exist, not from the agreement",
    why:
      'A weak key means the attack HAS evidence to look at; it does not mean every string is a ' +
      'codeword. Setting the verdict from the existence of comparisons flags uniformly random strings ' +
      'at 100%.',
    owner: 'unit',
    expect: 'killed',
    patches: [
      {
        file: 'src/prc/weak.ts',
        anchor: 'const flagged = enough && agreement > limit;',
        replace: 'const flagged = comparisons > 0;',
      },
    ],
  },
  {
    id: 8,
    title: 'the weak-key probability is computed with N = C(k, t)',
    why:
      'Each appended row sums t - 1 rows of G0; the t-th entry of the check is its own unit column, ' +
      'which is not a row of G0 at all. C(k, t) is a bigger urn, so every weak-key probability in the ' +
      'table comes out too small.',
    owner: 'unit',
    expect: 'killed',
    patches: [
      {
        file: 'src/prc/params.ts',
        anchor: 'return binomial(k, t - 1);',
        replace: 'return binomial(k, t);',
      },
    ],
  },
  {
    id: 9,
    title: 'acceptance uses <= on a syndrome weight over only the first half of the checks',
    why:
      'Half the checks means half the expected weight against an unchanged threshold, so everything ' +
      'decodes — codewords, random strings, anything.',
    owner: 'unit',
    expect: 'killed',
    patches: [
      {
        file: 'src/prc/code.ts',
        anchor: '  const weight = syndromeWeight(sk, x);\n  const limit = threshold(sk.r);',
        replace:
          '  const weight = syndromeWeight({ ...sk, r: Math.floor(sk.r / 2) }, x);\n  const limit = threshold(sk.r);',
      },
      {
        file: 'src/prc/code.ts',
        anchor: 'return { weight, threshold: limit, accepted: weight < limit, checks: sk.r };',
        replace: 'return { weight, threshold: limit, accepted: weight <= limit, checks: sk.r };',
      },
    ],
  },
  {
    id: 10,
    title: 'the muted text token is degraded below 4.5:1',
    why:
      'A gate is worth exactly what a mutation proves. --text-dim carries every explanatory paragraph ' +
      'on the page; dropping its lightness to #5a6472 puts it at about 3.4:1 on the page background, ' +
      'under the 4.5:1 SC 1.4.3 needs. axe cannot see most of this page’s surfaces, so the kill has ' +
      'to come from the arithmetic contrast walk in e2e/contrast.ts.',
    owner: 'a11y',
    expect: 'killed',
    patches: [
      {
        file: 'src/style.css',
        anchor: '  --text-dim: #b3bdc8; /* muted by lower lightness, never by opacity */',
        replace: '  --text-dim: #5a6472; /* MUTATION: degraded below 4.5:1 */',
      },
    ],
  },
  {
    id: 11,
    title: 'the negative-claim sentence is deleted from the page',
    why:
      '§4.1d: delete the negative-claim text and assertion 3 must fail. A negative-claim test that ' +
      'survives its own text being removed is decorative.',
    owner: 'claims',
    expect: 'killed',
    patches: [
      {
        file: 'src/ui/weakPanel.ts',
        anchor:
          "export const NEGATIVE_CLAIM =\n" +
          "  'Passing the randomness checks on this page says nothing about whether these strings can be told ' +\n" +
          "  'from noise: for this key, anyone holding the public key can tell, without the secret.';",
        replace: "export const NEGATIVE_CLAIM = '';",
      },
    ],
  },
  {
    id: 12,
    title: 'the Challenge accepts an unknown key mode',
    why: 'An unrecognized mode must not silently become the normal-key control.',
    owner: 'challengeUnit',
    expect: 'killed',
    patches: [{
      file: 'src/challenge/prc-game.ts',
      anchor: "if (mode !== 'weak-key' && mode !== 'normal-key') throw new TypeError('Unknown PRC Challenge mode.');",
      replace: "if (false && mode !== 'weak-key' && mode !== 'normal-key') throw new TypeError('Unknown PRC Challenge mode.');",
    }],
  },
  {
    id: 13,
    title: 'the Challenge accepts a hidden world outside one bit',
    why: 'The fair two-world game is undefined if its hidden value is not exactly 0 or 1.',
    owner: 'challengeUnit',
    expect: 'killed',
    patches: [{
      file: 'src/challenge/prc-game.ts',
      anchor: "if (bit !== 0 && bit !== 1) throw new TypeError('The hidden world must be 0 or 1.');",
      replace: "if (false && bit !== 0 && bit !== 1) throw new TypeError('The hidden world must be 0 or 1.');",
    }],
  },
  {
    id: 14,
    title: 'the Challenge stops drawing G again when its rows are dependent',
    why: 'G must have independent rows before weak mode copies one row. Otherwise the normal key can carry a repeated row or another relation among its rows, and both the named attack and generic decoding get a signal that the page says is not there.',
    owner: 'challengeUnit',
    expect: 'killed',
    patches: [{
      file: 'src/challenge/prc-game.ts',
      anchor: '} while (rankF2(words, CHALLENGE_N) !== CHALLENGE_N);',
      replace: '} while (false && rankF2(words, CHALLENGE_N) !== CHALLENGE_N);',
    }],
  },
  {
    id: 15,
    title: 'the repeated row is injected into normal mode instead of weak mode',
    why: 'This reverses the condition that separates the attack arm from its negative control.',
    owner: 'challengeUnit',
    expect: 'killed',
    patches: [{
      file: 'src/challenge/prc-game.ts',
      anchor: "if (mode === 'weak-key') {",
      replace: "if (mode === 'normal-key') {",
    }],
  },
  {
    id: 16,
    title: 'weak mode copies a row onto itself',
    why: 'Choosing the same index twice leaves no public repeated pair and silently removes the attack signal.',
    owner: 'challengeUnit',
    expect: 'killed',
    patches: [{
      file: 'src/challenge/prc-game.ts',
      anchor: 'const second = rawSecond >= first ? rawSecond + 1 : rawSecond;',
      replace: 'const second = first + rawSecond * 0;',
    }],
  },
  {
    id: 17,
    title: 'the codeword and uniform world constructors are swapped',
    why: 'The checker bit and the generated sample must name the same world.',
    owner: 'challengeUnit',
    expect: 'killed',
    patches: [{
      file: 'src/challenge/prc-game.ts',
      anchor: 'if (bit === 0) {',
      replace: 'if (bit === 1) {',
    }],
  },
  {
    id: 18,
    title: 'the public mask is omitted from the codeword world',
    why: 'The returned mask and sample must obey the declared public masked-codeword construction.',
    owner: 'challengeUnit',
    expect: 'killed',
    patches: [{
      file: 'src/challenge/prc-game.ts',
      anchor: 'const key: PublicKey = { n: CHALLENGE_N, g: CHALLENGE_G, G: words, wordsPerRow: WORDS_PER_ROW, z: packedZ };',
      replace: 'const key: PublicKey = { n: CHALLENGE_N, g: CHALLENGE_G, G: words, wordsPerRow: WORDS_PER_ROW, z: new Uint32Array(packedZ.length) };',
    }],
  },
  {
    id: 19,
    title: 'Bernoulli noise fires on nineteen outcomes instead of one',
    why: 'Inverting the one-in-twenty condition changes eta from 0.05 to 0.95 and invalidates the exact prediction.',
    owner: 'challengeUnit',
    expect: 'killed',
    patches: [{
      file: 'src/challenge/prc-game.ts',
      anchor: 'if (below(20) === 0) setBit(noise, index);',
      replace: 'if (below(20) !== 0) setBit(noise, index);',
    }],
  },
  {
    id: 20,
    title: 'the uniform world becomes the all-zero string',
    why: 'A deterministic control sample would let a wrong distinguisher win for a non-cryptographic reason.',
    owner: 'challengeUnit',
    expect: 'killed',
    patches: [{
      file: 'src/challenge/prc-game.ts',
      anchor: 'for (let index = 0; index < CHALLENGE_N; index++) sample[index] = below(2);',
      replace: 'for (let index = 0; index < CHALLENGE_N; index++) sample[index] = 0;',
    }],
  },
  {
    id: 21,
    title: 'the codeword drops half of the public generator product',
    why: 'Both 32-bit halves of the seed u, and so of each public 64-bit row, contribute to the declared linear codeword.',
    owner: 'challengeUnit',
    expect: 'killed',
    patches: [{
      file: 'src/challenge/prc-game.ts',
      anchor: 'const seed = Uint32Array.of(word() >>> 0, word() >>> 0);',
      replace: 'const seed = Uint32Array.of(word() >>> 0, word() & 0);',
    }],
  },
  {
    id: 22,
    title: 'the default hidden-world sampler is forced to zero',
    why: 'A constant hidden bit destroys the fair-prior baseline and lets a constant answer win every trial.',
    owner: 'challengeUnit',
    expect: 'killed',
    patches: [{
      file: 'src/challenge/prc-game.ts',
      anchor: 'const bit = (options.randomBit ?? (() => below(2) as 0 | 1))();',
      replace: 'const bit = (options.randomBit ?? (() => 0 as 0 | 1))();',
    }],
  },
  {
    id: 23,
    title: 'the exact integer return-type guard is disabled',
    why: 'Booleans and other Python values must not be coerced into valid world guesses.',
    owner: 'challengeUnit',
    expect: 'killed',
    patches: [{
      file: 'src/challenge/prc-game.ts',
      anchor: 'if (raw === 0 || raw === 1) return raw;',
      replace: 'if (raw === 0 || raw === 1 || typeof raw === \'boolean\') return Number(raw) as 0 | 1;',
    }],
  },
  {
    id: 24,
    title: 'challenge accepts a non-None oracle argument',
    why: 'The one concrete Python oracle signature is part of the fail-closed game contract.',
    owner: 'challengeUnit',
    expect: 'killed',
    patches: [{
      file: 'src/challenge/prc-game.ts',
      anchor: "if (argument !== null) return fail(new TypeError('Call challenge(None).'));",
      replace: "if (false && argument !== null) return fail(new TypeError('Call challenge(None).'));",
    }],
  },
  {
    id: 25,
    title: 'a second challenge query is accepted',
    why: 'More than one immutable view changes the declared query budget and can change an attack result.',
    owner: 'challengeUnit',
    expect: 'killed',
    patches: [{
      file: 'src/challenge/prc-game.ts',
      anchor: "if (queried) return fail(new Error('This game allows one challenge(None) call.'));",
      replace: "if (false && queried) return fail(new Error('This game allows one challenge(None) call.'));",
    }],
  },
  {
    id: 26,
    title: 'oracle failure is no longer sticky',
    why: 'A student must not recover from an invalid call and continue the same trial with a valid query.',
    owner: 'challengeUnit',
    expect: 'killed',
    patches: [{
      file: 'src/challenge/prc-game.ts',
      anchor: 'if (failure) throw failure;',
      replace: 'if (false && failure) throw failure;',
    }],
  },
  {
    id: 27,
    title: 'a closed oracle remains callable',
    why: 'No capability may be reused after the immutable trial has been scored.',
    owner: 'challengeUnit',
    expect: 'killed',
    patches: [{
      file: 'src/challenge/prc-game.ts',
      anchor: "if (closed) throw new Error('This game is already closed.');",
      replace: "if (false && closed) throw new Error('This game is already closed.');",
    }],
  },
  {
    id: 28,
    title: 'the Challenge win condition is inverted',
    why: 'This is the checker condition whose silent reversal would award a wrong world guess.',
    owner: 'challengeUnit',
    expect: 'killed',
    patches: [{
      file: 'src/challenge/prc-game.ts',
      anchor: 'won: guess === bit,',
      replace: 'won: guess !== bit,',
    }],
  },
  {
    id: 29,
    title: 'the rendered correct/incorrect title is inverted',
    why: 'The visible verdict must agree with the checker rather than praising a losing guess.',
    owner: 'challengeUnit',
    expect: 'killed',
    patches: [{
      file: 'src/challenge/prc-game.ts',
      anchor: "title: guess === bit ? 'Correct sample world' : 'Incorrect sample world',",
      replace: "title: guess !== bit ? 'Correct sample world' : 'Incorrect sample world',",
    }],
  },
  {
    id: 30,
    title: 'the rank test of G always reports full rank',
    why: 'The rank test is what makes the normal key free of relations among its rows; a test that always says yes leaves dependent keys in the game.',
    owner: 'challengeUnit',
    expect: 'killed',
    patches: [{
      file: 'src/challenge/prc-game.ts',
      anchor: '  return rank;\n}',
      replace: '  return rank * 0 + rows;\n}',
    }],
  },
  {
    id: 31,
    title: 'the oracle reply also carries the hidden world',
    why: 'challenge(None) may return only public values; a reply that names the world lets any program win every game.',
    owner: 'challengeUnit',
    expect: 'killed',
    patches: [{
      file: 'src/challenge/prc-game.ts',
      anchor: 'return structuredClone(view) as unknown as WireValue;',
      replace: 'return structuredClone({ ...view, bit }) as unknown as WireValue;',
    }],
  },
  {
    id: 32,
    title: 'the default bounded draw always returns 0',
    why: 'Every game must use fresh crypto randomness for z, the hidden world, the weak pair and the noise.',
    owner: 'challengeUnit',
    expect: 'killed',
    patches: [{
      file: 'src/challenge/prc-game.ts',
      anchor: 'if (value < limit) return value % upper;',
      replace: 'if (value < limit) return 0;',
    }],
  },
  {
    id: 33,
    title: 'the result text names the wrong world',
    why: 'The detail line a student reads after each game must name the world that the checker used.',
    owner: 'challengeUnit',
    expect: 'killed',
    patches: [{
      file: 'src/challenge/prc-game.ts',
      anchor: "const WORLD_NAMES = ['a noisy codeword (world 0)', 'a random string (world 1)'] as const;",
      replace: "const WORLD_NAMES = ['a random string (world 1)', 'a noisy codeword (world 0)'] as const;",
    }],
  },
  {
    id: 34,
    title: 'the noise rate stated in the view is changed',
    why: 'eta = 0.05 is what the stated prediction 0.7025 rests on; the constant, the view and the encoder must agree.',
    owner: 'challengeUnit',
    expect: 'killed',
    patches: [{
      file: 'src/challenge/prc-game.ts',
      anchor: 'export const CHALLENGE_ETA = 0.05;',
      replace: 'export const CHALLENGE_ETA = 0.1;',
    }],
  },
  {
    id: 35,
    title: 'the game record loses the size of G',
    why: 'The exported record of a game states the size of G that the game used.',
    owner: 'challengeUnit',
    expect: 'killed',
    patches: [{
      file: 'src/challenge/prc-game.ts',
      anchor: 'record: { mode, eta: CHALLENGE_ETA, rows: CHALLENGE_N, columns: CHALLENGE_G },',
      replace: 'record: { mode, eta: CHALLENGE_ETA, rows: CHALLENGE_N },',
    }],
  },
];

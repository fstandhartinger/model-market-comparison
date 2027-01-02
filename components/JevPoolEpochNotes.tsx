export function JevPoolEpochNotes({ epoch, revision }: { epoch: 'e1' | 'e2'; revision?: string }) {
  if (epoch === 'e1') return <p className="mt-3" data-bh-jev-e1-method>
    Pool Epoch 1 (Oct–Nov 2026) retains the v1.6.0 reference scale and every published score, cost and rank.
    Rows on d1203 and later reserve draws belong to <a className="text-accent underline" href="/jev-models/epoch-2">Pool Epoch 2 (Dec 2026+)</a>.
    Their results are not equated onto E1.
  </p>;
  const archived = revision === 'v1.8.31' || revision === 'v1.8.32' || revision === 'v1.8.33';
  return <div className="space-y-3" data-bh-jev-e2-method>
    <p>Pool Epoch 2 (Dec 2026+) uses the harder reserve pool from d1203 onward. Four-anchor measurements show an Intelligence and Calibration shift from the v1.6.0 reference scale. E2 is ranked separately and is not equated onto Pool Epoch 1.</p>
    <p>The reference draw is d1203 (v1.6-regular-20261203), with zero offset. Four strong anchors equate d1206 (+0.51 Intelligence / +0.91 Calibration) and d1209 (+3.06 Intelligence / +1.01 Calibration) onto d1203. The 95% offset intervals are about 7–10 points wide; cross-draw differences below about {archived ? '2–3' : '4–5'} Capability points are within equating uncertainty. APUS-Reflex-v2.3 and Vera Large 3o differ by about 0.12 Capability points after equating, so their order is not resolved by these measurements. Draw offsets were fitted with the frozen score_v16 scorer; displayed d1203 anchors use the 10 s rule (score_v17). Re-fitting on the v17 reference side would lower Vera Large 3o&apos;s Capability by about 0.15 and change no rank.</p>
    <p>E2 shares the 300-item public set (E1 P). The public-versus-sealed gap reference is draw-specific: G_med is 40.19 on d1203/d1206 and 45.53 on d1209. Capability is the mean of Intelligence and Calibration; Composite A/B/C uses the same scoring convention as E1. The frozen Jev-class limits remain USD 0.064594655 per 1,000 decisions and 1.232957 s median latency.</p>
    <p>{archived ? 'Each system answered 1,500 decisions.' : 'Each system was presented with 1,500 decisions.'} Decisions taking longer than 10.000 s count as failed. The d1203 Torchcast Decision 27B and decider-12b anchor measurements each include 3 such failures out of 1,500; H2O Lightning 4B and Quyet 1.0 Large have none.</p>
    {revision !== 'v1.8.31' && <p>From v1.8.32, the three d1209 additions (Torchcast Decision 31B v1.0, Torchcast Decision 4B v1.3 and Arcbright Elf 1 12B r2) each completed 1,500/1,500 decisions with 0 &gt;10 s. Their raw per-draw scores are retained alongside the equated scores.</p>}
    {revision !== 'v1.8.31' && revision !== 'v1.8.32' && <p>From v1.8.33, Cloudflare Clef-2 joins on d1209 equated onto d1203: 1,500/1,500 complete, 0 &gt;10 s, with the v1.8.0 MoE Qwen 3B-active GPU-time cost basis.</p>}
    {revision !== 'v1.8.31' && revision !== 'v1.8.32' && revision !== 'v1.8.33' && <p>From v1.8.34, Starlord-27B-v2.4 and the NVFP4 and BF16 builds of Blink v0.5 join on d1209, equated to d1203. Starlord is a priority run.</p>}
    {revision === 'v1.8.35' && <p>From v1.8.35, Forge 3.31B v1.0 and Forge 1.99B v1.0 join on d1209, equated to d1203.</p>}
    {revision === 'v1.8.36' && <p>From v1.8.36, Starlord-4B-v2.4 joins on d1209, equated to d1203.</p>}
    {revision === 'v1.8.37' && <p>From v1.8.37, all three Sage-Decision-1.5 sizes join on d1209, equated to d1203.</p>}
    {revision === 'v1.8.38' && <p>From v1.8.38, Gemini Decision 2 joins on d1209, equated to d1203.</p>}
    {revision === 'v1.8.39' && <p>From v1.8.39, NVIDIA-Nemotron-3.5-Decision-8B (NVFP4, BF16) and APUS-Reflex-2.1 (Think, Think-S) join on d1216, equated to d1203.</p>}
    {revision === 'v1.8.40' && <p>From v1.8.40, TypeSafe Jev 1.16.0 (hosted API) joins on d1216, equated to d1203.</p>}
    {revision === 'v1.8.41' && <p>From v1.8.41, LP-Decision-31B and H2O-Lightning-4B v2.0 (default and JevBench mode) join on d1216, equated to d1203.</p>}
    {revision === 'v1.8.42' && <p>From v1.8.42, Bev-large joins as a priority run on d1216, equated to d1203.</p>}
    {revision === 'v1.8.43' && <p>From v1.8.43, T-Decision-1 (27B, 9B) and lg-decision-4B join on d1216, equated to d1203.</p>}
    {revision === 'v1.8.44' && <p>From v1.8.44, pplx-decider-v1.3 (27B, Flash 4B), kudhab, and Valen-Decision-1.5 (27B, 9B, 4B) join on d1216, equated to d1203.</p>}
    {revision === 'v1.8.45' && <p>From v1.8.45, KnowLine (31B-Gen2, 12B-Gen1, 9B-Gen2) and Copernicus-31B join on d1216, equated to d1203.</p>}
    {revision === 'v1.8.46' && <p>From v1.8.46, Adjudex 9B v6 joins on d1216, equated to d1203.</p>}
    {revision === 'v1.8.47' && <p>From v1.8.47, H2O-Lightning-27B v2.0 (default and JevBench mode) join on d1216, equated to d1203.</p>}
    {revision === 'v1.8.48' && <p>From v1.8.48, SearchJev-27B joins on d1216, equated to d1203.</p>}
    {revision === 'v1.8.49' && <p>From v1.8.49, Starlord-4B-v2.6-EVoD-preview joins on d1216, equated to d1203.</p>}
    {revision === 'v1.8.50' && <p>From v1.8.50, Starlord-27B-v2.6-EVoD-preview joins on d1216, equated to d1203.</p>}
    {revision === 'v1.8.51' && <p>From v1.8.51, TrieDecision-4B joins on d1216, equated to d1203.</p>}
    {revision === 'v1.8.52' && <p>From v1.8.52, UbiAgent Meteor v1.0 and Granite Switch 4.1.2 join on d1216, equated to d1203.</p>}
    {revision === 'v1.8.53' && <p>From v1.8.53, Starlord-27B-v2.6.1-EVoD-preview joins on d1221, equated to d1203.</p>}
    {revision === 'v1.8.54' && <p>From v1.8.54, Starlord-4B-v2.6.1-EVoD-preview joins on d1221, equated to d1203.</p>}
    {revision === 'v1.8.55' && <p>From v1.8.55, WeMM-Decision-1220 (27B) joins on d1221, equated to d1203.</p>}
    {revision === 'v1.8.56' && <p>From v1.8.56, Starlord-27B-v2.5 joins on d1221, equated to d1203.</p>}
    {revision === 'v1.8.57' && <p>From v1.8.57, Starlord-4B-v2.5 joins on d1221, equated to d1203.</p>}
    {revision === 'v1.8.58' && <p>From v1.8.58, Vektor-D1 joins on d1221, equated to d1203.</p>}
    {revision === 'v1.8.59' && <p>From v1.8.59, ten rows join on d1221, equated to d1203: Cogent-Large, Tetractys Nano v3.1.0, Sleabhac 27B, IF-YFXJ-27B-v4, IF-YFXJ-32B-v2 and updated weights for five ClassOne models.</p>}
    {revision === 'v1.8.60' && <p>From v1.8.60, four rows join on d1221, equated to d1203: YURIS-Decision, Duumvir Decider 31B, APUS-Reflex-2.2-Loop and APUS-Reflex-2.2-Think.</p>}
    {revision === 'v1.8.61' && <p>From v1.8.61, four rows join from d1206, equated to d1203: SubQ Snap 1.3, Kai-Decider-31B-Gemma4, Kai-Decider-30B-Glimmer and PurpleMIST-Mini-2.0.</p>}
    {revision === 'v1.8.62' && <p>From v1.8.62, four rows join on d1223, equated to d1203: ColdSnow-Qwen3.6-35B-A3B, WeMM-Decision-1220 (27B, 21 Dec 2026 weights), Ainvest-Decision-31b-v3.0 and PKU-KCL-Meteor-v1.5-27B.</p>}
    {revision === 'v1.8.63' && <p>From v1.8.63, three more rows join on d1223, equated to d1203: Starlord-27B-v2.6, GLiDE-27B and Jeffan-27B-1211.</p>}
    {revision === 'v1.8.64' && <p>From v1.8.64, two more rows join on d1223, equated to d1203: Copernicus-57B and APUS-Reflex4-10M.</p>}
    {revision === 'v1.8.65' && <p>From v1.8.65, one more row joins on d1223, equated to d1203: Seligo2-31B.</p>}
    {revision === 'v1.8.66' && <p>From v1.8.66, four more rows join on d1223, equated to d1203: GLiDE-9B, Jeffan-9B-1211, PKU-KCL-Meteor-v1.5-9B and PKU-KCL-Meteor-v1.5-4B.</p>}
    {revision === 'v1.8.67' && <p>From v1.8.67, one more row joins on d1223, equated to d1203: Starlord-27B-v2.7.</p>}
    {revision === 'v1.8.68' && <p>From v1.8.68, four more rows join on d1223, equated to d1203: Darwin-27B-RSI-Decision, Stealth-Sheep-27B, Matilda-Decision-v1 and Fovea v0.2 (2.6B).</p>}
    {revision === 'v1.8.69' && <p>From v1.8.69, two more rows join on d1223, equated to d1203: MetaDecision-31B-Rain-v3.2 and Nirnaya Turbo 1.0.</p>}
    {revision === 'v1.8.70' && <p>From v1.8.70, one more row joins on d1223, equated to d1203: MetaDecision-12B-Rain.</p>}
    {revision === 'v1.8.71' && <p>From v1.8.71, one more row joins on d1223, equated to d1203: Starlord-27B-v2.8.</p>}
    {revision === 'v1.8.72' && <p>From v1.8.72, four more rows join on d1223, equated to d1203: SenseNova Decision 4B, OneJev1.6-27B, Cerno 9B v1.2 and Cerno 4B v1.3. Cross-draw equating uncertainty note updated from about 2–3 to about 4–5 Capability points.</p>}
    {revision === 'v1.8.73' && <p>From v1.8.73, three more rows join on d1223, equated to d1203: StandardOne-35B-SH, Cerno 27B v1.1 and Saif 27B r3.</p>}
    {revision === 'v1.8.74' && <p>From v1.8.74, two more rows join on d1223, equated to d1203: Cerno 31B v1 and FlyAI Decision 4B (1223).</p>}
    {revision === 'v1.8.75' && <p>From v1.8.75, three more rows join on d1223, equated to d1203: FlexDM-LoRA 2.1, Diorite G4 31B v1.0 and AutoTrust Decider Pro Vision 27B v1.1.</p>}
    {revision === 'v1.8.76' && <p>From v1.8.76, one more row joins on d1223, equated to d1203: Liquamen.</p>}
    {revision === 'v1.8.77' && <p>From v1.8.77, one more row joins on d1223, equated to d1203: Polyphonic v9.</p>}
    {revision === 'v1.8.78' && <p>From v1.8.78, one more row joins on d1223, equated to d1203: blink-27b.</p>}
    {revision === 'v1.8.79' && <p>From v1.8.79, one more row joins on d1223, equated to d1203: MOBIUS-1.</p>}
    {revision === 'v1.8.80' && <p>From v1.8.80, one more row joins on d1223, equated to d1203: SingVL S1 27B.</p>}
    {revision === 'v1.8.81' && <p>From v1.8.81, three more rows join on d1223, equated to d1203: GS1-9B, GS1-4B and CueReflex-E4B v0.4.</p>}
    {revision === 'v1.8.82' && <p>From v1.8.82, one more row joins on d1223, equated to d1203: LightDecision-1 4B.</p>}
    {revision === 'v1.8.83' && <p>From v1.8.83, one more row joins on d1223, equated to d1203: Drex Max v1 (open weights).</p>}
    {revision === 'v1.8.84' && <p>From v1.8.84, four more rows join on d1223, equated to d1203: Tractus-decision-0.8B, Tractus-decision-2B, Tractus-decision-4B and Tractus-decision-9B.</p>}
    {revision === 'v1.8.85' && <p>From v1.8.85, one more row joins on d1223, equated to d1203: LightDecision-1 27B.</p>}
    {revision === 'v1.8.86' && <p>From v1.8.86, one more row joins on d1223, equated to d1203: Drex v1.5 (open weights).</p>}
    {revision === 'v1.8.87' && <p>From v1.8.87, one more row joins on d1223, equated to d1203: Drex v2.0 (open weights).</p>}
    {revision === 'v1.8.88' && <p>From v1.8.88, two more rows join on d1223, equated to d1203: OpenJev 2 (FP8) and FlyAI Decision 27B.</p>}
    {revision === 'v1.8.89' && <p>From v1.8.89, one more row joins on d1223, equated to d1203: Qwen4-35B-A3B-Decision.</p>}
    {revision === 'v1.8.90' && <p>From v1.8.90, one more row joins on d1223, equated to d1203: OpenJev 1.1.</p>}
    {revision === 'v1.8.91' && <p>From v1.8.91, one more row joins on d1223, equated to d1203: GS1-2B.</p>}
    {revision === 'v1.8.92' && <p>From v1.8.92, two more rows join on d1223, equated to d1203: StartLux-Decision v1.1 4B Instant and StartLux-Decision v1.1 9B Instant.</p>}
    {revision === 'v1.8.93' && <p>From v1.8.93, five more rows join on d1223, equated to d1203: StartLux-Decision v1.1 0.8B Instant, StartLux-Decision v1.1 2B Instant, Saif 2B r3, Saif 4B r3 and Saif 9B r3.</p>}
    {revision === 'v1.8.94' && <p>From v1.8.94, four more rows join on d1223, equated to d1203: LP-Decision-2B, LP-Decision-4B, OneJev1.6-4B and OneJev1.6-9B.</p>}
    {revision === 'v1.8.95' && <p>From v1.8.95, one more row joins on d1223, equated to d1203: Boole-4B.</p>}
    {revision === 'v1.8.96' && <p>From v1.8.96, two more rows join on d1223, equated to d1203: Nirnaya Flash 1.0 and FlyAI Decision 4B Loop.</p>}
    {revision === 'v1.8.97' && <p>From v1.8.97, two more rows join on d1223, equated to d1203: Verdin-4B v1.3 and Nexus SmallDecision 26B A4B v2.0.</p>}
    {revision === 'v1.8.98' && <p>From v1.8.98, one more row joins on d1223, equated to d1203: GS1-27B.</p>}
    {revision === 'v1.8.99' && <p>From v1.8.99, one more row joins on d1223, equated to d1203: AnyJev-Tacitus-31B.</p>}
    {revision === 'v1.8.100' && <p>From v1.8.100, one more row joins on d1223, equated to d1203: Artemis-Decision-35B-FP8.</p>}
    {revision === 'v1.8.101' && <p>From v1.8.101, one more row joins on d1223, equated to d1203: Soku 2.1.</p>}
    {revision === 'v1.8.102' && <p>From v1.8.102, one more row joins on d1223, equated to d1203: ColdSnow-Qwen3.8-27B.</p>}
    {revision === 'v1.8.103' && <p>From v1.8.103, one more row joins on d1223, equated to d1203: Luopan-4B-v1.1.</p>}
    {revision === 'v1.8.104' && <p>From v1.8.104, one more row joins on d1223, equated to d1203: munku (Gemma 4 31B).</p>}
    {revision === 'v1.8.105' && <p>From v1.8.105, one more row joins on d1223, equated to d1203: Logits Sigma-1 (Gemma 4 31B).</p>}
    {revision === 'v1.8.106' && <p>From v1.8.106, five more rows join on d1223, equated to d1203: jeff (GLiFormer Large v1), GLiNER2 Large v1, GLiNER2.5 Base v1, GLiNER2.5 Multi v1 and GLiNER2.5 Small v1.</p>}
    {revision === 'v1.8.107' && <p>From v1.8.107, one more row joins on d1223, equated to d1203: Mako 4B v1.0.</p>}
    {revision === 'v1.8.108' && <p>From v1.8.108, one more row joins on d1223, equated to d1203: WeText-Decision-v1.</p>}
    {revision === 'v1.8.109' && <p>From v1.8.109, one more row joins on d1223, equated to d1203: Sanad-Duet.</p>}
    {revision === 'v1.8.110' && <p>From v1.8.110, one more row joins on d1223, equated to d1203: DawDun 4B v1.2.</p>}
    {revision === 'v1.8.111' && <p>From v1.8.111, one more row joins on d1223, equated to d1203: Polyphonic v11.</p>}
    {revision === 'v1.8.112' && <p>From v1.8.112, one more row joins on d1223, equated to d1203: Laya System One (GLiClass).</p>}
    {revision === 'v1.8.113' && <p>From v1.8.113, two more rows join on d1223, equated to d1203: uno-150m-gym and uno-320m-gym.</p>}
    {revision === 'v1.8.114' && <p>From v1.8.114, one more row joins on d1223, equated to d1203: eshbartur (Qwen3.5 4B).</p>}
    {revision === 'v1.8.115' && <p>From v1.8.115, one more row joins on d1223, equated to d1203: CoCo-Decision-2.4-4B.</p>}
    {revision === 'v1.8.116' && <p>From v1.8.116, one more row joins on d1223, equated to d1203: Sieve-9B-v3.</p>}
    {revision === 'v1.8.117' && <p>From v1.8.117, one more row joins on d1223, equated to d1203: LingDT-Decision-Fast-1.1 (FP8).</p>}
    {revision === 'v1.8.118' && <p>From v1.8.118, one more row joins on d1223, equated to d1203: vLLM-SR d3-flash.</p>}
    {revision === 'v1.8.119' && <p>From v1.8.119, two more rows join on d1223, equated to d1203: RSI-Jev v7.1-VL 4B and RSI-Jev v7.0-VL 4B.</p>}
    {revision === 'v1.8.120' && <p>From v1.8.120, one more row joins on d1223, equated to d1203: Domr Decide Loop 4B v1.</p>}
    {revision === 'v1.8.121' && <p>From v1.8.121, one more row joins on d1223, equated to d1203: Sieve-27B-v2.</p>}
    {revision === 'v1.8.122' && <p>From v1.8.122, two more rows join on d1223, equated to d1203: Uzhi-Decide-4B and Uzhi-Decide-9B.</p>}
    {revision === 'v1.8.123' && <p>From v1.8.123, one more row joins on d1223, equated to d1203: Jina Decision v1.</p>}
    {revision === 'v1.8.124' && <p>From v1.8.124, one more row joins on d1223, equated to d1203: ColdSnow-Qwen3.8-27B-v2.</p>}
    {revision === 'v1.8.125' && <p>From v1.8.125, one more row joins on d1223, equated to d1203: Minimodels Decision Fast.</p>}
    {revision === 'v1.8.126' && <p>From v1.8.126, one more row joins on d1223, equated to d1203: Polyphonic v12.</p>}
    {revision === 'v1.8.127' && <p>From v1.8.127, four more rows join on d1223, equated to d1203: EmbeddingGemma 2 Typed Decision, Prism, LGD-Branch-4B and Logits-Sigma-1-Duo (Prism unpriced/unranked; Logits-Sigma-1-Duo listed unranked as a two-model ensemble). Also applies three text-only footnote/link-availability corrections on jina-decision-v1, lingdt-decision-fast-1.1-fp8, laya-gliclass, polyphonic-v9 and polyphonic-v11 with no numeric changes.</p>}
    {revision === 'v1.8.128' && <p>From v1.8.128, one more row joins on d1223, equated to d1203: Ameli Decision 0.6B v1.1.</p>}
    {revision === 'v1.8.129' && <p>From v1.8.129, one more row joins on d1223, equated to d1203: ezpz-1.</p>}
    {revision === 'v1.8.130' && <p>From v1.8.130, six more rows join on d1223, equated to d1203: Horopter 1B, Horopter 0.4B, Karpo Decision 9B, Karpo Decision 4B, Karpo Decision 2B and Karpo Decision 0.8B.</p>}
    {revision === 'v1.8.131' && <p>From v1.8.131, two more rows join on d1223, equated to d1203: Migom 4B and Migom 2B.</p>}
    {revision === 'v1.8.132' && <p>From v1.8.132, two more rows join on d1223, equated to d1203: Strands Decider 2B Hobson v21 and Strands Decider 2B Qwen3.5 v1.</p>}
    {revision === 'v1.8.133' && <p>From v1.8.133, four more rows join on d1223, equated to d1203: Tacit 9B, Tacit 8B, Tacit 2B and Tacit 1.7B.</p>}
    {revision === 'v1.8.134' && <p>From v1.8.134, two more rows join on d1223, equated to d1203: Valen Decision 1.5 2B and Valen Decision 1.5 0.8B.</p>}
    {revision === 'v1.8.135' && <p>From v1.8.135, one more row joins on d1223, equated to d1203: Karpo Decision 12B.</p>}
    {revision === 'v1.8.136' && <p>From v1.8.136, one more row joins on d1223, equated to d1203: Sors-2B v6.2 (4 Dec 2026).</p>}
    {revision === 'v1.8.137' && <p>From v1.8.137, one more row joins on d1223, equated to d1203: Minimodels Decision Speed.</p>}
    {revision === 'v1.8.138' && <p>From v1.8.138, one more row joins on d1223, equated to d1203: Uzhi-Decide-9B v2.0.</p>}
    {revision === 'v1.8.139' && <p>From v1.8.139, one more row joins on d1223, equated to d1203: GS1-0.8B.</p>}
    {revision === 'v1.8.140' && <p>From v1.8.140, one more row joins on d1223, equated to d1203: H2O-Lightning-4B-Nemotron-Nano.</p>}
    {revision === 'v1.8.141' && <p>From v1.8.141, three more rows join on d1223, equated to d1203: T-Decision-1-4B, T-Decision-1-2B and T-Decision-1-0.8B.</p>}
    {revision === 'v1.8.142' && <p>From v1.8.142, one more row joins on d1223, equated to d1203: Inola Decider Open 1.8.4.</p>}
    {revision === 'v1.8.143' && <p>From v1.8.143, three more rows join on d1223, equated to d1203: Decido-1 26B-A4B, Decido-1-Fast 1.7B and Decido-1-Ultra 0.6B.</p>}
    {revision === 'v1.8.144' && <p>From v1.8.144, two more rows join on d1223, equated to d1203: GLiNER2.5-multi-Decide and GLiNER2.5-Decide-1B.</p>}
    {revision === 'v1.8.145' && <p>From v1.8.145, one more row joins on d1223, equated to d1203: AutoTrust-Decider-Pro-35B.</p>}
    {revision === 'v1.8.146' && <p>From v1.8.146, one more row joins on d1223, equated to d1203: MOBIUS-1 Flash.</p>}
    {revision === 'v1.8.147' && <p>From v1.8.147, three more rows join on d1223, equated to d1203: d3-nano, d3-lite and d3-edge.</p>}
    {revision === 'v1.8.148' && <p>From v1.8.148, two more rows join on d1223, equated to d1203: d3.1-nano and d3-ultra.</p>}
    {revision === 'v1.8.149' && <p>From v1.8.149, two more rows join on d1223, equated to d1203: PieDecision-0.8B-v1.3 and PieDecision-4B-v1.3.</p>}
    {revision === 'v1.8.150' && <p>From v1.8.150, four more rows join on d1223, equated to d1203: Vela 2.0 0.3B, Vela 2.0 0.8B, Vela 2.0 4B and Vela 2.0 9B.</p>}
    {revision === 'v1.8.151' && <p>From v1.8.151, four more rows join on d1223, equated to d1203: Decido-1-Max 26B-A4B, LP-Cyber 1.9B, LP-Cyber 4B and LP-Cyber 9B. The availability note of LingDT-Decision-Fast-1.1 (FP8) is corrected; no number changes.</p>}
    {revision === 'v1.8.152' && <p>From v1.8.152, SenseNova Decision 4B shows a new measurement on d1223 with new serving code and the author&apos;s opt-in decisive profile. The weights are unchanged, and the row states both readings.</p>}
    {revision === 'v1.8.153' && <p>From v1.8.153, two more rows join on d1223, equated to d1203: Stealth-Sheep-2B and OpenJev Flash 9B.</p>}
    {revision === 'v1.8.154' && <p>From v1.8.154, four more rows join on d1223, equated to d1203: Matilda-Decision-v1-Edge, Matilda-Decision-v1-Nano, Matilda-Decision-v1-Mini and Matilda-Decision-v1-Flash.</p>}
    {revision === 'v1.8.155' && <p>From v1.8.155, five more rows join on d1223, equated to d1203: JPT-0.8B, JPT-9B, Bielik-One 4B, Bielik-One 7B v3.0 and Bielik-One 11B v3.1.</p>}
    {revision === 'v1.8.156' && <p>From v1.8.156, one more row joins on d1223, equated to d1203: Lumma-Fev-4B-v2.</p>}
    {revision === 'v1.8.157' && <p>From v1.8.157, one more row joins on d1223, equated to d1203: Lumma-Fev-27B-v2.</p>}
    {revision === 'v1.8.158' && <p>From v1.8.158, one more row joins on d1223, equated to d1203: dddd-decision-model-v1.0.</p>}
    {revision === 'v1.8.159' && <p>From v1.8.159, one more row joins on d1223, equated to d1203: RWKV7-Decision-2.9B.</p>}
    {revision === 'v1.8.160' && <p>From v1.8.160, two more rows join on d1223, equated to d1203: onepass 0.6B and onepass 1.7B.</p>}
    {revision === 'v1.8.161' && <p>From v1.8.161, one more row joins on d1223, equated to d1203: Mica v0.5 4B (INT8).</p>}
    {revision === 'v1.8.162' && <p>From v1.8.162, two more rows join on d1223, equated to d1203: Colibri 2B and Colibri 4B.</p>}
    {revision === 'v1.8.163' && <p>From v1.8.163, three more rows join on d1223, equated to d1203: Rev-gen1-nano, Rev-gen1-micro and Rev-gen1-mini.</p>}
    {revision === 'v1.8.164' && <p>From v1.8.164, two more rows join on d1223, equated to d1203: Decisio mini 4B v1 (calibrated) and Decisio 12B v3 (commit).</p>}
    {revision === 'v1.8.165' && <p>From v1.8.165, one more row joins on d1223, equated to d1203: Rev-gen1-midi.</p>}
    {revision === 'v1.8.166' && <p>From v1.8.166, one more row joins on d1223, equated to d1203: Lumma-Fev-0.1B-v2.</p>}
    {revision === 'v1.8.167' && <p>From v1.8.167, one more row joins on d1223, equated to d1203: Decisio mini 4B v1 (commit).</p>}
    {revision === 'v1.8.168' && <p>From v1.8.168, one more row joins on d1223, equated to d1203: Kroha-decision.</p>}
    {revision === 'v1.8.169' && <p>From v1.8.169, one more row joins on d1223, equated to d1203: AirDecision-4B-v1.3.</p>}
    {revision === 'v1.8.170' && <p>From v1.8.170, one more row joins on d1223, equated to d1203: Uzhi-Decide-9B v2.4.</p>}
    {revision === 'v1.8.171' && <p>From v1.8.171, two more rows join on d1223, equated to d1203: wps-decision-1 v1.0 and wps-decision-1 v1.1.</p>}
    {revision === 'v1.8.172' && <p>From v1.8.172, two more rows join on d1223, equated to d1203: ReflexLM-18.9B-v1.0 and hdatf-Decision-4B-ko-v1.</p>}
    {revision === 'v1.8.173' && <p>From v1.8.173, one more row joins on d1223, equated to d1203: LION-4B-V1.0.</p>}
    {revision === 'v1.8.174' && <p>From v1.8.174, one more row joins on d1223, equated to d1203: Krit-Decider.</p>}
    {revision === 'v1.8.175' && <p>From v1.8.175, one more row joins on d1223, equated to d1203: tiny-decision-1.1b.</p>}
    {revision === 'v1.8.176' && <p>From v1.8.176, Uzhi-Decide-9B v2.4 and Uzhi-Decide-4B show a second measurement on d1223 using the author&apos;s JevBench adapter (PR #262 at 4492b330). The weights are unchanged.</p>}
    {revision === 'v1.8.177' && <p>From v1.8.177, one more row joins on d1223, equated to d1203: Uzhi-Decide-9B v2.5 Cleanroom.</p>}
    {revision === 'v1.8.178' && <p>From v1.8.178, one more row joins on d1223, equated to d1203: CyberHound-4B v1.</p>}
    {revision === 'v1.8.179' && <p>From v1.8.179, one more row joins on d1223, equated to d1203: VLX-Decide-1.1-27B-Preview (JevBench mode).</p>}
    {revision === 'v1.8.180' && <p>From v1.8.180, one more row joins on d1223, equated to d1203: Polyphonic v15.</p>}
    {revision === 'v1.8.181' && <p>From v1.8.181, two more rows join on d1223, equated to d1203: DecisionGator 0.5.0 and D-Edge-Decision.</p>}
    {revision === 'v1.8.182' && <p>From v1.8.182, two more rows join on d1223, equated to d1203: Jevora-9B v1 (V1.6) and Jevora-27B v1.</p>}
    {revision === 'v1.8.183' && <p>From v1.8.183, two more rows join on d1223, equated to d1203: Sav-4B (Q8_0) and Sav-0.8B (Q8_0).</p>}
    {revision === 'v1.8.184' && <p>From v1.8.184, one more row joins on d1223, equated to d1203: Inkling-2-Mini-TTH-Decision v4.0 (Thinking OFF).</p>}
    {revision === 'v1.8.185' && <p>From v1.8.185, RWKV7-Decision-2.9B shows a second measurement on d1223 with the low-latency reader of the author&apos;s v1.1. The weights are unchanged.</p>}
    {revision === 'v1.8.186' && <p>From v1.8.186, the LP-Decision-31B row names the licence of the revision that was measured (3127381c) and links to it. No E2 score or rank changes.</p>}
    {revision === 'v1.8.187' && <p>From v1.8.187, five more rows join on d1223, equated to d1203: AutoLab-Jev 27B, Minimodels Fusion, Metror-R1, Xiaoyi SearchJev 27B A4 and OnePass Gemma 4 31B v7.</p>}
    {revision === 'v1.8.188' && <p>From v1.8.188, one more row joins on d1223, equated to d1203: PieDecision-2-2B.</p>}
    {revision === 'v1.8.189' && <p>From v1.8.189, two more rows join on d1223, equated to d1203: Kai Decider 27B (Qwen3.8) and Kai Decider 26B (Inkling 2 Mini).</p>}
    {revision === 'v1.8.190' && <p>From v1.8.190, one more row joins on d1223, equated to d1203: Tsukuyomi Decision 1.</p>}
    {revision === 'v1.8.191' && <p>From v1.8.191, two more rows join on d1223, equated to d1203: Piccolo1.5-9B and Piccolo1.5-4B.</p>}
    {revision === 'v1.8.192' && <p>From v1.8.192, one more row joins on d1223, equated to d1203: Piccolo1.5-27B.</p>}
    {revision === 'v1.8.193' && <p>From v1.8.193, one more row joins on d1223, equated to d1203: Larva 64M.</p>}
    {revision === 'v1.8.194' && <p>From v1.8.194, two more rows join on d1223, equated to d1203: Juanito 4B and Juan y Medio 14B.</p>}
    {revision === 'v1.8.195' && <p>From v1.8.195, one more row joins on d1223, equated to d1203: OmniDecision v1.</p>}
    {revision === 'v1.8.196' && <p>From v1.8.196, one more row joins on d1223, equated to d1203: Cortex-0.59B System-One.</p>}
    {revision === 'v1.8.197' && <p>From v1.8.197, one more row joins on d1223, equated to d1203: Polyphonic v21.</p>}
    {revision === 'v1.8.198' && <p>From v1.8.198, one more row joins on d1223, equated to d1203: AirDecision-4B-v1.4.</p>}
    {revision === 'v1.8.199' && <p>From v1.8.199, one more row joins on d1223, equated to d1203: Polyphonic v23.</p>}
    {revision === 'v1.8.200' && <p>From v1.8.200, two more rows join on d1223, equated to d1203: FinDecide Qwen4-35B-A3B FP8 and River Decider v0.</p>}
    {revision === 'v1.8.201' && <p>From v1.8.201, one more row joins on d1223, equated to d1203: MetaDecision-12B-Rain-v2.</p>}
    {revision === 'v1.8.202' && <p>From v1.8.202, one more row joins on d1223, equated to d1203: jev-enc-ko-v3.</p>}
    {revision === 'v1.8.203' && <p>From v1.8.203, two more rows join on d1223, equated to d1203: Speed X 2.1 and Speed X 2.1 Mini.</p>}
    {revision === 'v1.8.204' && <p>From v1.8.204, one more row joins on d1223, equated to d1203: Zenu 85M v2.</p>}
    {revision === 'v1.8.205' && <p>From v1.8.205, PieDecision-4B-v1.3 shows a full-coverage re-measurement on d1223 after the author&apos;s serving-code fix (cbdb29bf) added Yes/No criteria support, moving the row from partial unranked to ranked. The weights are unchanged.</p>}
    {revision === 'v1.8.206' && <p>From v1.8.206, two more rows join on d1223, equated to d1203: Judith v2 and Judith ML v2.</p>}
    {revision === 'v1.8.207' && <p>From v1.8.207, one more row joins on d1223, equated to d1203: AXV-3B-D.</p>}
    {revision === 'v1.8.208' && <p>From v1.8.208, one more row joins on d1223, equated to d1203: Prelude-Decision-9B v0.1.</p>}
    {revision === 'v1.8.209' && <p>From v1.8.209, one more row joins on d1223, equated to d1203: Qwen3.5-4B Decision LoRA v3.1.</p>}
    {revision === 'v1.8.210' && <p>From v1.8.210, one more row joins on d1223, equated to d1203: MetaDecision-4B-Rain.</p>}
    <p>Use-case radar and language cells are populated for every E2 system, each with at least 30 decisions. These breakdowns retain their raw per-draw values. Subject-topic radar is omitted because these E2 draws do not have verified subject-topic labels. Category-key counts are the largest per-system count across these draws; each plotted value and language cell carries its own n. Open/sealed splits per category are not available in these aggregate receipts.</p>
    <p>APUS_Reflex2.2 (3 Dec draw) stays unranked and unpriced: neither a public tariff nor a public parameter count is available. It has no Composite or rank. Payment buys scheduling priority only; priority runs carry the existing marker.</p>
    {archived && <p>Re-measurement of the remaining E1 Composite top 10 and the 15 d1122 reruns is underway on d1209 and will join E2 in an upcoming addendum release.</p>}
  </div>;
}

    /* ============================================================================
     * 模块 6：全流程高仿真演练工厂（SimulationFactory）
     * ============================================================================ */

    import type {
      ApprovedPackageEntry,
      BlueprintSpec,
      BrickEntry,
      CollectiveMemoryProfile,
      DebateItem,
      DebateLedgerData,
      DeliverableEntry,
      LangCode
    } from './adapters';
    import { I18nManager, getDimensionSpec } from './config-i18n';
    import { DecoherenceVerifier } from './analysis-patch';
    import { TheaterScriptEngine, type DebateSimulationHooks } from './runtime-debate';

    export interface SimulationTextResponse {
      text: string;
      finishReason: 'stop' | 'length';
    }

    export interface SimulationMcpToolResponse {
      ok: boolean;
      isError: boolean;
      text: string;
      truncated: boolean;
      rawChars: number;
    }

    function escapeHtmlText(value: unknown): string {
      return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    /** 内置全流程高仿真模拟演练工厂 */
    export class SimulationFactory {
      static async delay(ms: number, signal: AbortSignal | null = null): Promise<void> {
        if (signal?.aborted) {
          return Promise.reject(new DOMException('用户终止任务', 'AbortError'));
        }
        return new Promise<void>((resolve, reject) => {
          const onAbort = (): void => {
            clearTimeout(timer);
            reject(new DOMException('用户终止任务', 'AbortError'));
          };
          const timer = setTimeout(() => {
            signal?.removeEventListener('abort', onAbort);
            resolve();
          }, ms);
          signal?.addEventListener('abort', onAbort, { once: true });
        });
      }

      static _resolveLang(lang?: string | null): LangCode {
        return I18nManager.normalizeLang(lang);
      }

      static _isEnglish(lang?: string | null): boolean {
        return this._resolveLang(lang) === 'en-US';
      }

      static asDebateHooks(): DebateSimulationHooks {
        return {
          mockClientConsultation: ctx => this.mockClientConsultation(ctx),
          mockReviewerProposals: (stage, mode, ctx, lang) => this.mockReviewerProposals(stage, mode, ctx, lang),
          mockPmRebuttal: (ledger, openItems, lang) => this.mockPmRebuttal(ledger, openItems, lang),
          mockReviewerReconsider: (ledger, contested, lang) => this.mockReviewerReconsider(ledger, contested, lang)
        };
      }

      /** 从完整需求书中提取干净、闭合、不断词的短标题（避免出现括号未闭合或英文半词被腰斩） */
      static _extractCleanTopic(userGoal: string, fallback: string, maxLen = 36): string {
        const raw = String(userGoal || '').replace(/\r\n/g, '\n').trim();
        if (!raw) return fallback;

        const firstLine = raw.split('\n').map(s => s.trim()).find(Boolean) || raw;
        const stripped = firstLine
          .replace(/^【[^】]{1,12}】\s*[:：]?\s*/, '')
          .replace(/^(?:Objective|Goal|Task|Brief)\s*[:：]\s*/i, '')
          .replace(/^为\s*/, '')
          .trim();

        const quotedMatch = stripped.match(/[「《"“]([^」》"”]{2,48})[」》"”]/);
        let candidate = quotedMatch && quotedMatch[1] ? quotedMatch[1].trim() : stripped;
        // 优先移除末尾括号内的补充说明（如“（含 Python/JS 清洗脚本...）”），保留完整主标题
        const withoutTrailingParens = candidate.replace(/\s*[（(][^）)]*[）)]\s*[。！？!?；;]*$/, '').trim();
        if (withoutTrailingParens.length >= 4) {
          candidate = withoutTrailingParens;
        }
        candidate = candidate.replace(/[，。；;：:！？!?]+$/, '').trim();
        if (!candidate) return fallback;

        if (candidate.length <= maxLen) return candidate;
        let cut = candidate.slice(0, maxLen);
        // 避免在英文单词/版本号中间硬截断（如 "Pyt..."）
        if (/[A-Za-z0-9]$/.test(cut) && /^[A-Za-z0-9]/.test(candidate.slice(maxLen))) {
          cut = cut.replace(/[A-Za-z0-9._/-]+$/, '');
        }
        // 移除任何未闭合的括号或引号碎片
        const bracketPairs = [
          [/[（(]/g, /[）)]/g, /[（(][^）)]*$/],
          [/[【\[]/g, /[】\]]/g, /[【\[][^】\]]*$/],
          [/[「《“]/g, /[」》”]/g, /[「《“][^」》”]*$/]
        ];
        for (const [openRe, closeRe, tailRe] of bracketPairs) {
          const opens = (cut.match(openRe) || []).length;
          const closes = (cut.match(closeRe) || []).length;
          if (opens > closes) {
            cut = cut.replace(tailRe, '').trim();
          }
        }
        cut = cut.replace(/[\s/、，,;；:：\-—(（【\[「《"“]+$/, '').trim();
        return (cut || fallback) + '…';
      }

      static _buildSingleConsultationReply({
        roleKey,
        question,
        ledger,
        isEn
      }: {
        roleKey: string;
        question?: string;
        ledger?: Partial<DebateLedgerData> | null;
        isEn: boolean;
      }): { answer: string; suggestedDirective: string; targetFile: string } {
        const q = String(question || '').trim();
        const firstTarget = (ledger?.items || []).find(it => it?.targetFile)?.targetFile || '';
        const stageName =
          ledger?.stage === 'blueprint'
            ? isEn
              ? 'blueprint plan'
              : '蓝图方案'
            : isEn
            ? 'final deliverables'
            : '终审成品';

        const asksContract = /契约|字典|字段|接口|schema|contract|interface/i.test(q);
        const asksTopology = /拓扑|连通|房间|地图|topology|room|corridor|map/i.test(q);
        const asksRedline = /红线|底线|越权|范围|边界|redline|scope|boundary|creep/i.test(q);
        const asksBudget = /预算|成本|报价|费用|工期|budget|cost|pricing|timeline/i.test(q);
        const asksFuse = /熔断|阈值|预警|红黄绿|circuit|threshold|rag|alert|trigger/i.test(q);
        const asksTradeoff = /风险|影响|后果|不改|跳过|利弊|取舍|区别|砍掉|删掉|risk|impact|consequence|skip|trade.?off|cut|drop/i.test(q);
        const asksAdjust = /加|增|补|改|调|删|砍|去掉|保留|加上|纳入|折中|需要|希望|要求|add|include|change|adjust|remove|cut|drop|keep|compromise|want|need|require/i.test(q);
        const asksConcept = /什么意思|是什么|啥意思|为什么|解释|通俗|大白话|干嘛|what is|what does|explain|plain|meaning|why/i.test(q);
        const isPureConcept = (asksConcept || (!asksAdjust && (asksContract || asksTopology || asksRedline || asksFuse))) && !asksAdjust;

        let answer = '';
        let suggestedDirective = '';

        if (roleKey === 'pm') {
          if (isEn) {
            if (asksContract) {
              answer = 'In plain English, a shared contract is a single vocabulary sheet for names and formats across files—so every section uses the exact same labels and fits together cleanly without mismatches.';
            } else if (asksTopology) {
              answer = 'Room topology is simply the floor-plan connection map showing which doors link which rooms, making sure players can always reach every clue and the exit with zero dead ends.';
            } else if (asksRedline) {
              answer = 'Redlines are your non-negotiable guardrails. Any reviewer suggestion that adds extra modules or violates those constraints gets rejected automatically unless you explicitly approve it.';
            } else if (asksBudget) {
              answer = `Keeping the ${stageName} focused on one core path controls effort and budget. Adding optional tiers is feasible, but keeping it to a concise summary table avoids inflating scope.`;
            } else if (asksFuse) {
              answer = 'A spend or schedule circuit-breaker is a simple rule (for example, pausing and escalating whenever variance exceeds 10%) so issues are caught early instead of after money is spent.';
            } else if (asksTradeoff) {
              answer = `If we skip contested items in the ${stageName}, delivery stays faster and leaner, with a minor trade-off on extra edge-case coverage. We can keep only the leanest must-have safeguards.`;
            } else {
              answer = `That makes practical sense. We can fold "${q.slice(0, 60)}" into the ${stageName} cleanly without expanding unrelated sections or breaking your redlines.`;
            }
            if (!isPureConcept) {
              suggestedDirective = asksBudget
                ? 'Include a concise budget variance threshold and lean option comparison without expanding core scope'
                : asksTradeoff
                ? 'Keep only high-impact acceptance checks and omit non-essential expansion items'
                : `Apply client alignment: ${q.slice(0, 90)}`;
            }
          } else {
            if (asksContract) {
              answer = '说白了，“共享契约”就是全团队共用的一张统一名词对照表，确保不同文件里同一个概念、字段名和口径完全一致，最后拼到一起不会互相打架。';
            } else if (asksTopology) {
              answer = '“连通拓扑”就是房间和走廊怎么相连的路线图，用来保证每个线索房间都进得去、出得来，不会出现死胡同或锁死通关的情况。';
            } else if (asksRedline) {
              answer = '“核心红线”就是你定下的硬底线。只要评审团提的构想碰了红线或者擅自加戏，产品经理会直接替你挡回去，绝不擅自扩范围。';
            } else if (asksBudget) {
              answer = `从成本和交付节奏看，${stageName}聚焦一套主方案最省力；如果你希望兼顾不同预算，只需补一张精简的三档区间对照表即可，不会拖慢进度。`;
            } else if (asksFuse) {
              answer = '“熔断阈值”就是提前定好止损线，比如预算超支超过 10% 或关键指标掉队时立刻停下来复盘止损，避免等钱花完了才发现跑偏。';
            } else if (asksTradeoff) {
              answer = `如果砍掉或跳过${stageName}里的分歧项，交付会更轻快、不臃肿，主要代价是少了部分拓展参考；只保留直接影响验收底线的条目最划算。`;
            } else {
              answer = `你的诉求很清楚。可以在严守红线的前提下，把「${q.slice(0, 44)}」精准融入本轮${stageName}，工作量可控且不牵动其他已定稿部分。`;
            }
            if (!isPureConcept) {
              suggestedDirective = asksBudget
                ? '补充精简版预算分档与超支止损阈值，保持单主方案聚焦执行'
                : asksTradeoff
                ? '仅保留影响交付底线的必要改动，剔除非核心拓展项'
                : `落实甲方协商决定：${q.slice(0, 76)}`;
            }
          }
        } else {
          if (isEn) {
            if (asksContract) {
              answer = 'From a quality-gate angle, skipping a shared contract is the #1 cause of broken cross-references between documents or code modules. Locking it early prevents costly rework.';
            } else if (asksTopology) {
              answer = 'Independent review checks topology strictly for unreachable rooms or mismatched door IDs so downstream scripts never reference a non-existent location.';
            } else if (asksRedline) {
              answer = 'Reviewers treat your redlines as hard boundaries: we flag defects inside scope and leave any optional scope extensions strictly for your sign-off.';
            } else if (asksBudget) {
              answer = 'From a risk perspective, tying budget tiers to clear go/no-go checkpoints protects downside risk without forcing a full second plan.';
            } else if (asksFuse) {
              answer = 'Having an explicit threshold turns vague monitoring into an objective check—everyone knows the exact number that triggers corrective action.';
            } else if (asksTradeoff) {
              answer = `The real trade-off in this ${stageName} is defect prevention versus complexity. Drop nice-to-have ideas freely, but keep fixes that close concrete acceptance gaps.`;
            } else {
              answer = `From an independent review standpoint, incorporating "${q.slice(0, 60)}" is sound as long as we state a clear, testable acceptance criterion.`;
            }
            if (!isPureConcept) {
              suggestedDirective = asksBudget
                ? 'Define explicit spend thresholds and go/no-go checkpoints in the delivery checklist'
                : asksTradeoff
                ? 'Retain defect-prevention items and drop optional scope additions'
                : `Add measurable acceptance criterion for: ${q.slice(0, 85)}`;
            }
          } else {
            if (asksContract) {
              answer = '站在独立把关视角说大白话：如果不统一口径，最容易出现“前面写A名字、后面叫B名字”的隐性错位，提前对齐能省掉后面大片返工。';
            } else if (asksTopology) {
              answer = '评审团核查拓扑主要是帮你防死路和防 ID 拼写不一致，避免写交互脚本时找不到对应房间。';
            } else if (asksRedline) {
              answer = '评审团把你的红线视为最高约束：只针对红线内的漏洞挑刺，涉及额外延展的想法全部留给你最终定夺。';
            } else if (asksBudget) {
              answer = '从风控角度看，给预算挂上明确的达标检查点就能控住风险，不需要大动干戈重写两套方案。';
            } else if (asksFuse) {
              answer = '把预警阈值写死成具体数字，执行时就不用靠感觉拍脑袋，到了红线大家立刻按预案动作。';
            } else if (asksTradeoff) {
              answer = `这次${stageName}的核心取舍在于“补漏洞”还是“加锦上添花”。锦上添花的建议完全可以驳回，只留能直接堵住交付风险的条目。`;
            } else {
              answer = `从独立把关视角补充：纳入「${q.slice(0, 44)}」是可行的，建议同步写明可核对的验收标准，避免执行走样。`;
            }
            if (!isPureConcept) {
              suggestedDirective = asksBudget
                ? '在验收清单中明确预算预警阈值与阶段复盘止损点'
                : asksTradeoff
                ? '仅保留堵住明确缺陷的条目，驳回非必要扩充项'
                : `明确可核对验收口径：${q.slice(0, 76)}`;
            }
          }
        }

        return {
          answer,
          suggestedDirective,
          targetFile: suggestedDirective ? firstTarget : ''
        };
      }

      static async mockClientConsultation({
        question = '',
        target = 'pm',
        roleKey = '',
        ledger = null,
        lang
      }: {
        question?: string;
        target?: string;
        roleKey?: string;
        ledger?: DebateLedgerData | null;
        lang?: string;
      } = {}): Promise<SimulationTextResponse> {
        await this.delay(260 + Math.floor(Math.random() * 161));
        const isEn = this._isEnglish(lang);
        const resolvedTarget = ['pm', 'reviewer', 'both'].includes(target)
          ? target
          : ['pm', 'reviewer', 'both'].includes(roleKey)
          ? roleKey
          : 'pm';

        if (resolvedTarget === 'both') {
          const pmReply = this._buildSingleConsultationReply({ roleKey: 'pm', question, ledger, isEn });
          const revReply = this._buildSingleConsultationReply({ roleKey: 'reviewer', question, ledger, isEn });
          const combinedAnswer = isEn
            ? `[Product Manager] ${pmReply.answer}\n[Independent Reviewer] ${revReply.answer}`
            : `【产品经理】${pmReply.answer}\n【独立评审】${revReply.answer}`;
          const suggestedDirective = pmReply.suggestedDirective || revReply.suggestedDirective || '';
          const targetFile = pmReply.targetFile || revReply.targetFile || '';
          return {
            text: JSON.stringify({ answer: combinedAnswer, suggestedDirective, targetFile }),
            finishReason: 'stop'
          };
        }

        const single = this._buildSingleConsultationReply({ roleKey: resolvedTarget, question, ledger, isEn });
        return {
          text: JSON.stringify(single),
          finishReason: 'stop'
        };
      }

      static async mockReviewerProposals(
        stage: 'blueprint' | 'final_qa' | string,
        mode: 'co_create' | 'critique_only' | string = 'co_create',
        context: {
          blueprint?: BlueprintSpec | null;
          deliverables?: Map<string, DeliverableEntry> | null;
          redlines?: string[];
        } = {},
        lang?: string
      ): Promise<SimulationTextResponse> {
        await this.delay(340);
        const isEn = this._isEnglish(lang);
        const { blueprint = null, deliverables = null } = context || {};

        if (stage === 'blueprint') {
          const firstTask = blueprint?.departments?.[0]?.tasks?.[0];
          const secondTask = blueprint?.departments?.[1]?.tasks?.[0] || firstTask;
          if (isEn) {
            const items = [
              {
                id: 'R1',
                category: 'Contract Gap',
                targetFile: firstTask?.filePath || '',
                proposal: 'Standardize shared field names and fallback rules in sharedSchema to prevent cross-team drift'
              },
              {
                id: 'R2',
                category: 'Scope Creep',
                targetFile: secondTask?.filePath || '',
                proposal: 'Build an additional multi-tenant cloud backend and user role management portal for future expansion'
              }
            ];
            if (mode === 'co_create') {
              items.push(
                {
                  id: 'R3',
                  category: 'Enhancement',
                  targetFile: secondTask?.filePath || '',
                  proposal: 'Add concise RAG (Red/Amber/Green) milestone health indicators to the launch checklist for quick executive review'
                },
                {
                  id: 'R4',
                  category: 'Enhancement',
                  targetFile: firstTask?.filePath || '',
                  proposal: 'Attach a multi-budget alternative execution comparison matrix for switching between lean and aggressive plans'
                }
              );
            } else {
              items.push({
                id: 'R3',
                category: 'Missing Edge Case',
                targetFile: secondTask?.filePath || '',
                proposal: 'Specify explicit escalation and pause thresholds for key milestones so acceptance criteria stay unambiguous'
              });
            }
            return { text: JSON.stringify({ items }), finishReason: 'stop' };
          }

          const items = [
            {
              id: 'R1',
              category: '契约冲突',
              targetFile: firstTask?.filePath || '',
              proposal: '在全局共享契约字典中统一核心字段命名与异常兜底规则，防止跨部门拼装偏移'
            },
            {
              id: 'R2',
              category: '需求越权',
              targetFile: secondTask?.filePath || '',
              proposal: '建议顺带增建独立云端多租户后台与会员权限系统，方便未来商业化扩展'
            }
          ];
          if (mode === 'co_create') {
            items.push(
              {
                id: 'R3',
                category: '构想优化',
                targetFile: secondTask?.filePath || '',
                proposal: '建议在交付清单中补充「核心里程碑红黄绿灯预警指标」，便于甲方快速复盘验收'
              },
              {
                id: 'R4',
                category: '构想优化',
                targetFile: firstTask?.filePath || '',
                proposal: '建议为方案额外附带一套多版本备选执行路径对比表，供不同预算场景切换'
              }
            );
          } else {
            items.push({
              id: 'R3',
              category: '边界遗漏',
              targetFile: secondTask?.filePath || '',
              proposal: '明确关键执行节点的异常熔断阈值，避免边界条件缺失导致验收口径不一'
            });
          }
          return { text: JSON.stringify({ items }), finishReason: 'stop' };
        }

        const paths = deliverables ? Array.from(deliverables.keys()) : [];
        const targetPath = paths[paths.length - 1] || paths[0] || '';
        if (isEn) {
          const items = targetPath
            ? [
                {
                  id: 'R1',
                  category: 'Missing Edge Case',
                  targetFile: targetPath,
                  proposal: `Add explicit recovery handling and daily RAG variance checks to ${targetPath} for closed-loop execution`
                }
              ]
            : [];
          if (mode === 'co_create' && paths[0]) {
            items.push({
              id: 'R2',
              category: 'Enhancement',
              targetFile: paths[0],
              proposal: 'Add a separate cross-channel executive analytics dashboard mockup to broaden reporting views'
            });
          }
          return { text: JSON.stringify({ items }), finishReason: 'stop' };
        }

        const items = targetPath
          ? [
              {
                id: 'R1',
                category: '边界遗漏',
                targetFile: targetPath,
                proposal: `建议在 ${targetPath} 中补齐边界恢复与每日红黄绿灯熔断检查条目，确保闭环落地`
              }
            ]
          : [];
        if (mode === 'co_create' && paths[0]) {
          items.push({
            id: 'R2',
            category: '构想优化',
            targetFile: paths[0],
            proposal: '建议额外增加一份跨渠道复盘仪表盘设计稿以扩展展示维度'
          });
        }
        return { text: JSON.stringify({ items }), finishReason: 'stop' };
      }

      static async mockPmRebuttal(
        ledger: DebateLedgerData | null | undefined,
        openItems: DebateItem[] = [],
        lang?: string
      ): Promise<SimulationTextResponse> {
        await this.delay(280);
        const isEn = this._isEnglish(lang);
        const items = openItems.length > 0 ? openItems : ledger?.items || [];

        const isRedWhite = Boolean(ledger?.redWhiteFaceEnabled);

        if (isEn) {
          const redlineHint =
            ledger && Array.isArray(ledger.redlines) && ledger.redlines.length > 0
              ? `Per client redline "${ledger.redlines[0].slice(0, 32)}"`
              : 'Per client scope boundaries';
          const payload: { responses: Array<Record<string, unknown>>; preservedStrengths?: string[] } = {
            responses: items.map(it => {
              if (it.id === 'R1') {
                return {
                  id: it.id,
                  position: 'accept',
                  rationale: 'Directly closes cross-module alignment and acceptance gaps; adopting in full',
                  amendedProposal: ''
                };
              }
              if (it.id === 'R2') {
                return {
                  id: it.id,
                  position: 'rebut',
                  rationale: `${redlineHint}, this exceeds delivery scope and introduces unnecessary complexity`,
                  amendedProposal: ''
                };
              }
              if (it.id === 'R3') {
                return {
                  id: it.id,
                  position: 'amend',
                  rationale: 'Valuable improvement; narrow it to 3 measurable checkpoint metrics to keep docs crisp',
                  amendedProposal: `${it.proposal} (limit to 3 measurable KPI checkpoints without adding extra sections)`
                };
              }
              return {
                id: it.id,
                position: 'rebut',
                rationale: 'Maintaining multiple parallel execution tracks dilutes focus; a single actionable master plan is cleaner',
                amendedProposal: ''
              };
            })
          };
          if (isRedWhite) {
            payload.preservedStrengths = [
              'Modular architecture skeleton with clean separation of responsibilities',
              'Verified sharedSchema contract alignment across core deliverables'
            ];
          }
          return {
            text: JSON.stringify(payload),
            finishReason: 'stop'
          };
        }

        const redlineHint =
          ledger && Array.isArray(ledger.redlines) && ledger.redlines.length > 0
            ? `依据甲方红线「${ledger.redlines[0].slice(0, 22)}」`
            : '依据甲方需求范围红线';
        const payload: { responses: Array<Record<string, unknown>>; preservedStrengths?: string[] } = {
          responses: items.map(it => {
            if (it.id === 'R1') {
              return {
                id: it.id,
                position: 'accept',
                rationale: '直击跨模块对接与验收闭环痛点，全盘采纳并写入执行指令',
                amendedProposal: ''
              };
            }
            if (it.id === 'R2') {
              return {
                id: it.id,
                position: 'rebut',
                rationale: `${redlineHint}，该提议超出本次交付边界，易引入无关复杂度，建议驳回`,
                amendedProposal: ''
              };
            }
            if (it.id === 'R3') {
              return {
                id: it.id,
                position: 'amend',
                rationale: '构想有价值但需控制篇幅，收敛为轻量检查条目即可',
                amendedProposal: `${it.proposal}（仅保留 3 条核心量化指标，不扩充冗余章节）`
              };
            }
            return {
              id: it.id,
              position: 'rebut',
              rationale: '增加多套备选方案会分散执行精力，维持聚焦单套可执行主方案更稳妥',
              amendedProposal: ''
            };
          })
        };
        if (isRedWhite) {
          payload.preservedStrengths = [
            '清晰的分层架构骨架与合理的部门职责划分',
            '已验证一致的核心共享契约与主干交付路径'
          ];
        }
        return {
          text: JSON.stringify(payload),
          finishReason: 'stop'
        };
      }

      static async mockReviewerReconsider(
        ledger: DebateLedgerData | null | undefined,
        contested: DebateItem[] = [],
        lang?: string
      ): Promise<SimulationTextResponse> {
        await this.delay(240);
        const isEn = this._isEnglish(lang);
        const targets = contested.length > 0 ? contested : (ledger?.items || []).filter(i => i.finalStatus === 'pending');

        if (isEn) {
          return {
            text: JSON.stringify({
              followups: targets.map(it => {
                if (it.id === 'R4') {
                  return {
                    id: it.id,
                    verdict: 'insist',
                    note: 'Budget-tier path comparison remains useful for client sign-off; escalating for client decision'
                  };
                }
                if (it.pmPosition === 'rebut') {
                  return {
                    id: it.id,
                    verdict: 'agree',
                    note: 'Agreed with PM boundary rationale; withdrawing this out-of-scope proposal'
                  };
                }
                return {
                  id: it.id,
                  verdict: 'agree',
                  note: 'Agreed with the scoped amendment; core risk is addressed cleanly'
                };
              })
            }),
            finishReason: 'stop'
          };
        }

        return {
          text: JSON.stringify({
            followups: targets.map(it => {
              if (it.id === 'R4') {
                return {
                  id: it.id,
                  verdict: 'insist',
                  note: '多预算备选路径对甲方拍板仍有参考价值，保留意见交由甲方最终裁决'
                };
              }
              if (it.pmPosition === 'rebut') {
                return {
                  id: it.id,
                  verdict: 'agree',
                  note: '认可产品经理援引的边界与红线依据，同意撤回该项提议'
                };
              }
              return {
                id: it.id,
                verdict: 'agree',
                note: '认可收敛后的折中方案，已覆盖核心关注点，达成共识'
              };
            })
          }),
          finishReason: 'stop'
        };
      }

      static async mockBlindBlueprintB(
        userGoal: string,
        dimensionKey = 'general_office',
        lang?: string
      ): Promise<SimulationTextResponse> {
        await this.delay(240);
        const isEn = this._isEnglish(lang);
        return {
          text: JSON.stringify(
            isEn
              ? {
                  approach: 'Event-driven modular core with decoupled state store and single-pass verification hooks',
                  modules: ['Core State Engine', 'Deterministic Adapter', 'Interactive Presentation Layer'],
                  highlights: ['Zero circular dependencies', 'Built-in fallback guards for edge states']
                }
              : {
                  approach: '事件驱动高内聚核心 + 解耦状态层 + 轻量自检钩子',
                  modules: ['核心状态机', '确定性契约适配层', '轻量交互呈现层'],
                  highlights: ['零循环依赖清晰分层', '内置边界异常兜底校验']
                }
          ),
          finishReason: 'stop'
        };
      }

      static async mockDualBlueprintMerge(
        blueprintA: Partial<BlueprintSpec> | null | undefined,
        blueprintB: { highlights?: string[] } | null | undefined,
        lang?: string
      ): Promise<SimulationTextResponse> {
        await this.delay(240);
        const isEn = this._isEnglish(lang);
        const merged = JSON.parse(JSON.stringify(blueprintA || {}));
        const hl = Array.isArray(blueprintB?.highlights)
          ? blueprintB.highlights.join(isEn ? '; ' : '；')
          : '';
        if (hl) {
          const base = String(merged.architectureSummary || '').trim();
          const suffix = isEn
            ? ` (Merged blind-draft highlights: ${hl})`
            : `（已融合盲写亮点：${hl}）`;
          merged.architectureSummary = `${base}${suffix}`.slice(0, 140);
        }
        return { text: JSON.stringify(merged), finishReason: 'stop' };
      }

      static async mockDramaCommentary(
        eventKey: string,
        payload: Record<string, unknown> = {},
        lang?: string
      ): Promise<string> {
        await this.delay(180);
        const isEn = this._isEnglish(lang);
        const teams = TheaterScriptEngine.getTeamNames(lang);
        if (isEn) {
          return `Live Desk: ${eventKey} update logged between ${teams.alpha} and ${teams.beta} — execution stays on track!`;
        }
        return `现场播报：「${teams.alpha}」与「${teams.beta}」围绕当前节点高效推进，战果已同步落盘！`;
      }

      static async mockRequirementSpec(
        userGoal: string,
        redlines: string[] = [],
        lang?: string
      ): Promise<SimulationTextResponse> {
        await this.delay(220);
        const isEn = this._isEnglish(lang);
        const topic = this._extractCleanTopic(userGoal, isEn ? 'Core Deliverable' : '核心交付物', 42);
        return {
          text: JSON.stringify(
            isEn
              ? {
                  coreGoal: `Deliver a complete, self-contained implementation for ${topic}`,
                  mustHaves: ['Aligned module contracts', 'Zero syntax or runtime errors', 'Complete end-to-end functionality'],
                  hardConstraints: Array.isArray(redlines) && redlines.length > 0 ? [...redlines] : ['Zero placeholders or TODO stubs'],
                  explicitStyle: ''
                }
              : {
                  coreGoal: `完整交付「${topic}」的核心可用成品与配套结构`,
                  mustHaves: ['跨文件接口契约一致', '零语法与运行时报错', '核心功能闭环完整可用'],
                  hardConstraints: Array.isArray(redlines) && redlines.length > 0 ? [...redlines] : ['严禁空壳占位符或 TODO 敷衍'],
                  explicitStyle: ''
                }
          ),
          finishReason: 'stop'
        };
      }

      static async mockPreferenceAlignment(
        reqSpec: { explicitStyle?: string } | null | undefined,
        memoryText = '',
        lang?: string
      ): Promise<SimulationTextResponse> {
        await this.delay(220);
        const isEn = this._isEnglish(lang);
        const explicitStyle = String(reqSpec?.explicitStyle || '').trim();
        const hasExplicitStyle = Boolean(explicitStyle);
        return {
          text: JSON.stringify(
            isEn
              ? {
                  styleDirectives: [
                    'Keep UI hierarchy crisp with clear visual contrast and balanced spacing',
                    'Prefer modular single-responsibility files with deterministic state guards'
                  ],
                  avoidRules: [
                    'Avoid verbose boilerplate prose or unrequested extra files',
                    'Never leave placeholder comments or stubbed handlers in deliverables'
                  ],
                  skippedConflicts: hasExplicitStyle
                    ? [`Waived historical default aesthetic in favor of explicit brief style: ${explicitStyle}`]
                    : []
                }
              : {
                  styleDirectives: [
                    '界面层级清晰、留白与对比度均衡，交互反馈即时明确',
                    '代码按高内聚单职责拆分，关键状态自带边界兜底'
                  ],
                  avoidRules: [
                    '禁止堆砌冗余废话或凭空拆分无关凑数文件',
                    '严禁在成品中残留占位注释、空壳回调或半成品逻辑'
                  ],
                  skippedConflicts: hasExplicitStyle
                    ? [`因当次需求明确指定风格「${explicitStyle}」，已自动豁免冲突的历史默认风格偏好`]
                    : []
                }
          ),
          finishReason: 'stop'
        };
      }

      static async mockMemoryDistillation(
        profile: Partial<CollectiveMemoryProfile> | null | undefined,
        lang?: string
      ): Promise<SimulationTextResponse> {
        await this.delay(280);
        const isEn = this._isEnglish(lang);
        const signals = profile && Array.isArray(profile.signals) ? profile.signals : [];
        const hasAvoid = signals.some(s => s && s.polarity === 'avoid');
        return {
          text: JSON.stringify(
            isEn
              ? {
                  traits: [
                    {
                      scope: 'global',
                      polarity: 'prefer',
                      category: 'style',
                      rule: 'Favor clean layout hierarchy, scannable sections, and crisp visual contrast',
                      rationale: 'Distilled from positive delivery ratings',
                      weight: 7
                    },
                    {
                      scope: 'global',
                      polarity: 'avoid',
                      category: 'workflow',
                      rule: 'Never emit stubbed handlers, TODO placeholders, or unrequested filler files',
                      rationale: hasAvoid ? 'Distilled from rework and penalty signals' : 'Core quality baseline',
                      weight: 9
                    }
                  ],
                  distilledBrief:
                    'Prefer clean visual hierarchy, modular architecture, and direct actionable output. Strictly avoid TODO stubs, redundant filler files, and unrequested scope creep.'
                }
              : {
                  traits: [
                    {
                      scope: 'global',
                      polarity: 'prefer',
                      category: 'style',
                      rule: '偏好层次清晰、留白克制、重点一眼可读的排版与现代视觉质感',
                      rationale: '提炼自历史正向点赞与加分反馈',
                      weight: 7
                    },
                    {
                      scope: 'global',
                      polarity: 'avoid',
                      category: 'workflow',
                      rule: '严禁输出空壳占位、TODO 敷衍或凭空拆分无关凑数文件',
                      rationale: hasAvoid ? '提炼自历史打回与扣分避坑信号' : '通用工程交付红线',
                      weight: 9
                    }
                  ],
                  distilledBrief:
                    '偏好：排版层次清晰、模块化高内聚、交付直接可用。禁区：严禁 TODO 空壳占位、禁止堆砌废话与无关凑数文件、禁止擅自越权扩充范围。'
                }
          ),
          finishReason: 'stop'
        };
      }

      static async mockMilestoneRoadmap(
        userGoal: string,
        dimensionKey = 'general_office',
        lang?: string,
        options: { targetMilestones?: number } = {}
      ): Promise<SimulationTextResponse> {
        await this.delay(260);
        const isEn = this._isEnglish(lang);
        const activeSpec = getDimensionSpec(dimensionKey, lang);
        const targetCount = Math.max(0, Number(options?.targetMilestones) || 0);
        const count = targetCount === 1 ? 1 : targetCount > 1 ? Math.min(6, targetCount) : 2;
        const milestones: Array<Record<string, unknown>> = [];

        if (dimensionKey === 'game_3d') {
          milestones.push({
            id: 'M1',
            title: isEn ? 'Playable Core Skeleton & Canvas Entry' : '可玩核心骨架与画布入口',
            goal: isEn
              ? 'Deliver core sanity/escape state machine, atmosphere lighting recipe, and an interactive Canvas entry (index.html).'
              : '先交付核心理智与逃生法则、环境光照配方以及可直接在浏览器点按交互的 Canvas 试玩入口（index.html）。',
            scopeNote: isEn ? 'Vertical playable slice & shared contract' : '可玩白盒骨架与共享契约',
            acceptanceCriteria: isEn ? 'Canvas renders cleanly with zero runtime errors' : '画布正常渲染、按钮交互有效且零运行时报错'
          });
          milestones.push({
            id: 'M2',
            title: isEn ? 'World Topology, Patrol Cast & Room Triggers' : '场景拓扑、巡逻角色与交互闭环',
            goal: isEn
              ? 'Expand frozen foundation with connected hospital room topology, patrolling head nurse roster, and room interaction trigger scripts.'
              : '在已冻结核心地基之上增量扩展 3D 室内连通拓扑、巡逻护士长阵容与房间线索交互触发器脚本。',
            scopeNote: isEn ? 'Incremental content & interaction closure' : '增量拓扑、角色与玩法闭环',
            acceptanceCriteria: isEn ? 'All room IDs aligned and M1 regressions stay green' : '房间 ID 完全对齐且全部 M1 回归断言保持绿灯'
          });
        } else {
          milestones.push({
            id: 'M1',
            title: isEn ? 'Core Master Plan & Foundation' : '核心主方案与基础骨架',
            goal: userGoal,
            scopeNote: isEn ? 'Primary deliverable foundation' : '建立核心主方案与基础结构',
            acceptanceCriteria: isEn ? 'Contracts aligned and redlines verified' : '契约一致且满足甲方全部核心红线'
          });
          milestones.push({
            id: 'M2',
            title: isEn ? 'Execution Expansion & Final Polish' : '配套扩展与落地闭环打磨',
            goal: isEn
              ? 'Add operational playbooks, metrics verification, and edge-case extensions on top of frozen M1 files.'
              : '在已冻结的 M1 核心成果之上增量补充配套落地模块、量化复盘标准与边界保障。',
            scopeNote: isEn ? 'Incremental extension without breaking M1' : '增量扩展并保护 M1 已验收内容',
            acceptanceCriteria: isEn ? 'Zero regressions and ready for clean delivery' : '零回归偏差并达到纯净交付标准'
          });
        }

        for (let i = milestones.length; i < count; i++) {
          milestones.push({
            id: `M${i + 1}`,
            title: isEn ? `Incremental Polish Stage #${i + 1}` : `增量演进阶段 #${i + 1}`,
            goal: isEn
              ? `Extend system capabilities and polish milestone ${i + 1} on top of frozen deliverables.`
              : `在已冻结前序成品之上推进第 ${i + 1} 阶段增量扩展与细节打磨。`,
            scopeNote: isEn ? 'Incremental module expansion' : '新增独立扩展模块并保持契约一致',
            acceptanceCriteria: isEn ? 'Zero runtime errors and all regressions pass' : '零报错并通过全部累计回归断言'
          });
        }

        return {
          text: JSON.stringify({
            projectTitle: this._extractCleanTopic(userGoal, activeSpec.name, 36),
            overallVision: activeSpec.name,
            milestones: milestones.slice(0, count)
          }),
          finishReason: 'stop'
        };
      }

      static mockRegressionAssertions(
        milestone: { index?: number } | null | undefined,
        deliverablesMap: Map<string, { content?: string }> = new Map(),
        lang?: string
      ): Array<{ id: string; milestoneIndex: number; title: string; checkJs: string }> {
        const isEn = this._isEnglish(lang);
        const mIndex = Math.max(0, Number(milestone?.index) || 0);
        const entryPath = DecoherenceVerifier.findHtmlEntry(deliverablesMap);
        if (!entryPath) return [];
        const entryContent = String(deliverablesMap.get(entryPath)?.content || '');
        const list = [
          {
            id: `M${mIndex + 1}_dom_ready`,
            milestoneIndex: mIndex,
            title: isEn ? `M${mIndex + 1} Entry DOM renders cleanly` : `M${mIndex + 1} 入口页面主体渲染正常`,
            checkJs: 'return Boolean(document.body && document.body.children.length > 0);'
          }
        ];
        if (/<canvas\b/i.test(entryContent)) {
          list.push({
            id: `M${mIndex + 1}_canvas_active`,
            milestoneIndex: mIndex,
            title: isEn ? `M${mIndex + 1} Primary Canvas has valid viewport` : `M${mIndex + 1} 主 Canvas 画布尺寸与上下文有效`,
            checkJs: 'const c = document.querySelector("canvas"); return Boolean(c && c.width > 0 && c.height > 0);'
          });
        }
        if (/id=["']btnStart["']/.test(entryContent)) {
          list.push({
            id: `M${mIndex + 1}_start_btn`,
            milestoneIndex: mIndex,
            title: isEn ? `M${mIndex + 1} Interactive Start control mounted` : `M${mIndex + 1} 启动交互按钮已正确挂载`,
            checkJs: 'return Boolean(document.getElementById("btnStart"));'
          });
        }
        return list.slice(0, 3);
      }

      /** 仿真态自动为游戏、软件与 6 大多媒体维度挂载匹配的预制积木直装工单（演示 0 Token 粘贴与 CONFIG 注入） */
      static _attachMockBrickToBlueprint(
        bp: BlueprintSpec,
        activeBricks: BrickEntry[] = [],
        activePackages: ApprovedPackageEntry[] = [],
        dimensionKey = 'game_3d',
        lang = 'zh-CN'
      ): BlueprintSpec {
        if (!bp || !Array.isArray(bp.departments) || bp.departments.length === 0) return bp;
        const list = Array.isArray(activeBricks) ? activeBricks.filter(b => b && b.id && b.code) : [];
        if (list.length === 0) return bp;

        const isEn = this._isEnglish(lang);
        const preferredByDimension: Record<string, RegExp> = {
          video_edit: /brick_canvas_video_recorder|video|recorder|canvas/i,
          video_prod: /brick_canvas_video_recorder|video|recorder|webaudio|sfx/i,
          music_edit: /brick_wav_audio_renderer|wav|audio|dsp/i,
          music_prod: /brick_wav_audio_renderer|wav|audio|webaudio|sfx/i,
          image_edit: /brick_image_filter_pipeline|image|filter|canvas/i,
          image_prod: /brick_image_filter_pipeline|image|filter|canvas/i,
          game_3d: /game|loop|camera|physics|audio|input|astar|grid|pool|collision/i
        };
        const preferredRe =
          preferredByDimension[dimensionKey] || /state|store|event|bus|form|valid|csv|storage|cache|util/i;
        const chosenBrick =
          list.find(b => preferredRe.test(`${b.id} ${b.name} ${b.category || ''}`)) || list[0];

        const brickParams: Record<string, string | number | boolean> = {};
        for (const item of (chosenBrick.configSchema || []).slice(0, 2)) {
          if (!item || !item.key) continue;
          if (item.type === 'number' && Number.isFinite(Number(item.defaultVal))) {
            brickParams[item.key] = Number(item.defaultVal);
          } else if (item.type === 'boolean') {
            brickParams[item.key] = Boolean(item.defaultVal);
          } else if (item.type === 'string') {
            brickParams[item.key] = String(item.defaultVal);
          }
        }

        const existingPaths = new Set(
          bp.departments.flatMap(d => (d.tasks || []).map(t => String(t.filePath || '').toLowerCase()))
        );
        const brickFilePath = chosenBrick.defaultPath || `modules/${chosenBrick.id}.js`;
        const brickTaskId = `task_brick_${String(chosenBrick.id).replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 24)}`;
        if (!existingPaths.has(brickFilePath.toLowerCase())) {
          const targetDept = bp.departments[0];
          targetDept.tasks = Array.isArray(targetDept.tasks) ? targetDept.tasks : [];
          targetDept.tasks.push({
            id: brickTaskId,
            title: isEn ? `Prefab Brick: ${chosenBrick.name}` : `预制积木直装：${chosenBrick.name}`,
            filePath: brickFilePath,
            dependsOn: [],
            refFiles: [],
            useBrick: chosenBrick.id,
            brickParams,
            brickNeedsCustomGlue: false,
            usePackages: [],
            interfaceContract: String(chosenBrick.interfaceSummary || `Export ${chosenBrick.name}`)
              .split('\n')
              .slice(0, 5)
              .join(' | '),
            antInstruction: isEn
              ? `Directly paste quarantined prefab brick "${chosenBrick.name}" with deterministic CONFIG parameter injection.`
              : `0 Token 直接粘贴检疫通过的预制积木「${chosenBrick.name}」并确定性注入顶部 CONFIG 参数。`
          });
        }

        const allTasks = bp.departments.flatMap(d => d.tasks || []);
        const htmlTask = allTasks.find(t => /\.html?$/i.test(t.filePath || ''));
        if (htmlTask) {
          if (!existingPaths.has(brickFilePath.toLowerCase())) {
            htmlTask.dependsOn = Array.from(new Set([...(htmlTask.dependsOn || []), brickTaskId]));
          }
          const pkgList = Array.isArray(activePackages) ? activePackages.filter(p => p && p.id) : [];
          const pkgMatchMap: Record<string, RegExp> = {
            game_3d: /three/i,
            video_edit: /ffmpeg_wasm|ffmpeg/i,
            video_prod: /gsap|three|lottie/i,
            music_edit: /wavesurfer|ffmpeg_wasm/i,
            music_prod: /tonejs|tone/i,
            image_edit: /fabricjs|fabric/i,
            image_prod: /fabricjs|html_to_image|lucide/i
          };
          const pkgRe = pkgMatchMap[dimensionKey];
          if (pkgRe && pkgList.length > 0) {
            const matchedPkg = pkgList.find(p => pkgRe.test(`${p.id} ${p.name}`));
            if (matchedPkg) {
              htmlTask.usePackages = Array.from(new Set([...(htmlTask.usePackages || []), matchedPkg.id]));
            }
          }
        }
        return bp;
      }

      static async mockArchitectBlueprint(
        userGoal: string,
        dimensionKey = 'general_office',
        lang?: string,
        ctx: {
          activeBricks?: BrickEntry[];
          activePackages?: ApprovedPackageEntry[];
          isIncremental?: boolean;
          milestoneIndex?: number;
          totalMilestones?: number;
          milestone?: { title?: string; goal?: string } | null;
          existingTitle?: string;
          existingSchema?: string;
        } = {}
      ): Promise<SimulationTextResponse> {
        const res = await this._mockArchitectBlueprintCore(userGoal, dimensionKey, lang, ctx);
        const activeBricks = Array.isArray(ctx?.activeBricks) ? ctx.activeBricks.filter(Boolean) : [];
        const isIncremental = Boolean(ctx?.isIncremental) && Math.max(0, Number(ctx?.milestoneIndex) || 0) > 0;
        const brickSupportedDimensions = new Set([
          'game_3d',
          'software_dev',
          'video_edit',
          'video_prod',
          'music_edit',
          'music_prod',
          'image_edit',
          'image_prod'
        ]);
        if (!isIncremental && activeBricks.length > 0 && brickSupportedDimensions.has(dimensionKey)) {
          try {
            const parsed = JSON.parse(res.text) as BlueprintSpec;
            this._attachMockBrickToBlueprint(parsed, activeBricks, ctx?.activePackages || [], dimensionKey, lang);
            return { ...res, text: JSON.stringify(parsed) };
          } catch {
            // 忽略解析异常
          }
        }
        return res;
      }

      static async _mockArchitectBlueprintCore(
        userGoal: string,
        dimensionKey = 'general_office',
        lang?: string,
        ctx: {
          isIncremental?: boolean;
          milestoneIndex?: number;
          totalMilestones?: number;
          milestone?: { title?: string; goal?: string } | null;
          existingTitle?: string;
          existingSchema?: string;
        } = {}
      ): Promise<SimulationTextResponse> {
        await this.delay(550);
        const isEn = this._isEnglish(lang);
        const milestoneIndex = Math.max(0, Number(ctx?.milestoneIndex) || 0);
        const totalMilestones = Math.max(1, Number(ctx?.totalMilestones) || 1);
        const isIncremental = Boolean(ctx?.isIncremental) && milestoneIndex > 0;
        const milestone = ctx?.milestone || null;

        if (dimensionKey === 'game_3d') {
          if (totalMilestones >= 2 && milestoneIndex === 0) {
            return {
              text: JSON.stringify(
                isEn
                  ? {
                      projectTitle: '3D Abandoned Hospital Escape Blueprint',
                      architectureSummary: 'M1 delivers the core sanity/escape state machine, atmosphere lighting recipe, and an interactive playable Canvas entry.',
                      sharedSchema: 'Room IDs: lobby, archive, pharmacy, operating, morgue | Corridors: corridor_west, corridor_east | Clues: 409, 712, 083 | Required Clues: 3',
                      departments: [
                        {
                          id: 'dept_rules',
                          name: 'Core Rules Direct Track',
                          complexity: 'simple',
                          supervisorGoal: 'Verify sanity decay and 3-clue escape condition state machine accuracy',
                          tasks: [
                            {
                              id: 'task_rules',
                              title: 'Core Sanity & Escape Rules Engine',
                              filePath: 'core/worldRules.js',
                              interfaceContract: 'export class HospitalRules { tickSanity(dt, inDark); checkEscape(keys); }',
                              antInstruction: 'Implement HospitalRules to manage player sanity and 3-code escape verification.'
                            }
                          ]
                        },
                        {
                          id: 'dept_entry_m1',
                          name: 'Atmosphere & Playable Entry Dept',
                          complexity: 'complex',
                          supervisorGoal: 'Ensure lighting recipe and interactive Canvas entry launch with zero errors',
                          tasks: [
                            {
                              id: 'task_terrain',
                              title: 'Atmosphere Lighting & Soundscape Recipe',
                              filePath: 'world/terrainRecipe.json',
                              interfaceContract: 'JSON object with biome, fogDensity, ambientLight, floorMaterial, soundscape',
                              antInstruction: 'Author the abandoned hospital lighting, fog, floor material, and soundscape JSON recipe.'
                            },
                            {
                              id: 'task_entry_html',
                              title: 'Interactive Playable Hospital Entry',
                              filePath: 'index.html',
                              dependsOn: ['task_rules', 'task_terrain'],
                              interfaceContract: 'Playable HTML5 Canvas entry wiring core rules with start button and live HUD',
                              antInstruction: 'Build an interactive Canvas playable entry (index.html) for the 3D Abandoned Hospital Escape prototype.'
                            }
                          ]
                        }
                      ]
                    }
                  : {
                      projectTitle: '3D 废弃医院逃生增量工程',
                      architectureSummary: 'M1 先交付核心理智逃生法则、环境声光配方与可直接交互试玩的 Canvas 入口，验收固化后再推进拓扑与角色扩展。',
                      sharedSchema: '房间ID: lobby, archive, pharmacy, operating, morgue | 走廊ID: corridor_west, corridor_east | 密码线索: 409, 712, 083 | 逃生所需线索数: 3',
                      departments: [
                        {
                          id: 'dept_rules',
                          name: '核心法则快办组',
                          complexity: 'simple',
                          supervisorGoal: '产品经理直管：确保理智值与逃生判定逻辑准确无误',
                          tasks: [
                            {
                              id: 'task_rules',
                              title: '核心法则状态机',
                              filePath: 'core/worldRules.js',
                              interfaceContract: 'export class HospitalRules { tickSanity(dt, inDark); checkEscape(keys); }',
                              antInstruction: '编写 HospitalRules 类管理理智值与 3 份病历密码逃生判定。'
                            }
                          ]
                        },
                        {
                          id: 'dept_entry_m1',
                          name: '氛围配方与可玩入口部',
                          complexity: 'complex',
                          supervisorGoal: '保证光照配方与 Canvas 交互试玩入口零报错且画面渲染正常',
                          tasks: [
                            {
                              id: 'task_terrain',
                              title: '环境光照与声场配方',
                              filePath: 'world/terrainRecipe.json',
                              interfaceContract: 'JSON 对象：包含 biome, fogDensity, ambientLight, soundscape',
                              antInstruction: '输出废弃医院的环境光照与声场参数 JSON。'
                            },
                            {
                              id: 'task_entry_html',
                              title: '可交互 Canvas 试玩启动入口',
                              filePath: 'index.html',
                              dependsOn: ['task_rules', 'task_terrain'],
                              interfaceContract: '包含 Canvas 渲染画面、HUD 状态栏与开始/探索交互按钮的可运行 HTML5 入口',
                              antInstruction: '编写可直接试玩的 index.html 入口，渲染废弃医院雷达与走廊 Canvas 画面并支持交互探索。'
                            }
                          ]
                        }
                      ]
                    }
              ),
              finishReason: 'stop'
            };
          }

          if (isIncremental && milestoneIndex === 1) {
            return {
              text: JSON.stringify(
                isEn
                  ? {
                      projectTitle: ctx.existingTitle || '3D Abandoned Hospital Escape Blueprint',
                      architectureSummary: 'M2 incrementally adds the 3D interior room connectivity graph, patrolling cast roster, and room interaction scripts without modifying frozen M1 modules.',
                      sharedSchema: ctx.existingSchema || 'Room IDs: lobby, archive, pharmacy, operating, morgue | Corridors: corridor_west, corridor_east | Clues: 409, 712, 083 | Required Clues: 3',
                      departments: [
                        {
                          id: 'dept_world_m2',
                          name: 'Interior Topology Expansion Dept',
                          complexity: 'simple',
                          supervisorGoal: 'Verify room connectivity graph has zero dead ends and aligns with M1 schema',
                          tasks: [
                            {
                              id: 'task_topology',
                              title: '3D Hospital Interior Connectivity Graph',
                              filePath: 'world/interiorTopology.json',
                              interfaceContract: 'JSON object with buildingName, floors, rooms, corridors, escapeExit',
                              antInstruction: 'Define connected room bounds and doors for lobby, archive, pharmacy, operating, and morgue.'
                            }
                          ]
                        },
                        {
                          id: 'dept_actors',
                          name: 'Cast & Interaction Department',
                          complexity: 'complex',
                          supervisorGoal: 'Ensure patrol waypoints and room triggers strictly match room IDs',
                          tasks: [
                            {
                              id: 'task_cast',
                              title: 'Cast Roster & Patrol Config',
                              filePath: 'entities/castRoster.json',
                              interfaceContract: 'JSON object with player, enemies, npcs',
                              antInstruction: 'Define player stats and Head Nurse patrol waypoints matching the topology IDs.'
                            },
                            {
                              id: 'task_script',
                              title: 'Room Interaction Trigger Script',
                              filePath: 'scripts/interactionScript.js',
                              dependsOn: ['task_topology', 'task_rules'],
                              interfaceContract: 'export function triggerRoomEvent(roomId, state) {}',
                              antInstruction: 'Implement room search events for archive clues, pharmacy sedative recovery, and exit unlock.'
                            }
                          ]
                        }
                      ]
                    }
                  : {
                      projectTitle: ctx.existingTitle || '3D 废弃医院逃生增量工程',
                      architectureSummary: 'M2 在保护 M1 冻结核心文件的前提下，增量补齐室内连通拓扑、巡逻护士长阵容与房间交互脚本。',
                      sharedSchema: ctx.existingSchema || '房间ID: lobby, archive, pharmacy, operating, morgue | 走廊ID: corridor_west, corridor_east | 密码线索: 409, 712, 083 | 逃生所需线索数: 3',
                      departments: [
                        {
                          id: 'dept_world_m2',
                          name: '室内拓扑扩展快办组',
                          complexity: 'simple',
                          supervisorGoal: '校验医院房间与走廊连通图无死路并严格对齐 M1 契约',
                          tasks: [
                            {
                              id: 'task_topology',
                              title: '3D 医院室内连通拓扑',
                              filePath: 'world/interiorTopology.json',
                              interfaceContract: 'JSON 对象：包含 floors, rooms, corridors, escapeExit',
                              antInstruction: '构建大厅、手术室、档案室、药房与太平间的 3D 连通图。'
                            }
                          ]
                        },
                        {
                          id: 'dept_actors',
                          name: '角色与交互脚本部',
                          complexity: 'complex',
                          supervisorGoal: '保证角色巡逻配置与房间交互脚本 ID 严丝合缝',
                          tasks: [
                            {
                              id: 'task_cast',
                              title: '角色阵容与巡逻配置',
                              filePath: 'entities/castRoster.json',
                              interfaceContract: 'JSON 对象：包含 player, enemies, npcs',
                              antInstruction: '定义玩家与巡逻护士长的属性、速度与巡逻路径 JSON。'
                            },
                            {
                              id: 'task_script',
                              title: '交互触发器脚本',
                              filePath: 'scripts/interactionScript.js',
                              dependsOn: ['task_topology', 'task_rules'],
                              interfaceContract: 'export function triggerRoomEvent(roomId, state) {}',
                              antInstruction: '编写档案室查病历、药房拿镇定剂与大门解锁交互逻辑。'
                            }
                          ]
                        }
                      ]
                    }
              ),
              finishReason: 'stop'
            };
          }

          if (!isIncremental) {
            return {
              text: JSON.stringify(
                isEn
                  ? {
                      projectTitle: '3D Abandoned Hospital Escape Blueprint',
                      architectureSummary: 'Simple core rules dispatch directly to workers; complex spatial topology and actor interaction tracks route through department supervisors before final PM review.',
                      sharedSchema: 'Room IDs: lobby, archive, pharmacy, operating, morgue | Corridors: corridor_west, corridor_east | Clues: 409, 712, 083 | Required Clues: 3',
                      departments: [
                        {
                          id: 'dept_world',
                          name: 'World & Topology Department',
                          complexity: 'complex',
                          supervisorGoal: 'Ensure lighting/audio recipe and room connectivity graph have zero dead ends',
                          tasks: [
                            {
                              id: 'task_terrain',
                              title: 'Atmosphere Lighting & Soundscape Recipe',
                              filePath: 'world/terrainRecipe.json',
                              interfaceContract: 'JSON object with biome, fogDensity, ambientLight, floorMaterial, soundscape',
                              antInstruction: 'Author the abandoned hospital lighting, fog, floor material, and soundscape JSON recipe.'
                            },
                            {
                              id: 'task_topology',
                              title: '3D Hospital Interior Connectivity Graph',
                              filePath: 'world/interiorTopology.json',
                              interfaceContract: 'JSON object with buildingName, floors, rooms, corridors, escapeExit',
                              antInstruction: 'Define connected room bounds and doors for lobby, archive, pharmacy, operating, and morgue.'
                            }
                          ]
                        },
                        {
                          id: 'dept_rules',
                          name: 'Core Rules Direct Track',
                          complexity: 'simple',
                          supervisorGoal: 'Verify sanity decay and 3-clue escape condition state machine accuracy',
                          tasks: [
                            {
                              id: 'task_rules',
                              title: 'Core Sanity & Escape Rules Engine',
                              filePath: 'core/worldRules.js',
                              interfaceContract: 'export class HospitalRules { tickSanity(dt, inDark); checkEscape(keys); }',
                              antInstruction: 'Implement HospitalRules to manage player sanity and 3-code escape verification.'
                            }
                          ]
                        },
                        {
                          id: 'dept_actors',
                          name: 'Cast & Interaction Department',
                          complexity: 'complex',
                          supervisorGoal: 'Ensure patrol waypoints and room triggers strictly match room IDs',
                          tasks: [
                            {
                              id: 'task_cast',
                              title: 'Cast Roster & Patrol Config',
                              filePath: 'entities/castRoster.json',
                              interfaceContract: 'JSON object with player, enemies, npcs',
                              antInstruction: 'Define player stats and Head Nurse patrol waypoints matching the topology IDs.'
                            },
                            {
                              id: 'task_script',
                              title: 'Room Interaction Trigger Script',
                              filePath: 'scripts/interactionScript.js',
                              dependsOn: ['task_topology', 'task_rules'],
                              interfaceContract: 'export function triggerRoomEvent(roomId, state) {}',
                              antInstruction: 'Implement room search events for archive clues, pharmacy sedative recovery, and exit unlock.'
                            }
                          ]
                        }
                      ]
                    }
                  : {
                      projectTitle: '3D 废弃医院逃生设计全案',
                      architectureSummary: '简单核心法则直派普通员工快速出稿；复杂的场景拓扑与角色交互板块交部门主管拆细把关，最后由产品经理终审。',
                      sharedSchema: '房间ID: lobby, archive, pharmacy, operating, morgue | 走廊ID: corridor_west, corridor_east | 密码线索: 409, 712, 083 | 逃生所需线索数: 3',
                      departments: [
                        {
                          id: 'dept_world',
                          name: '空间与拓扑建筑部',
                          complexity: 'complex',
                          supervisorGoal: '校验 3D 地形光照配方与医院楼层/房间连通拓扑无死路',
                          tasks: [
                            {
                              id: 'task_terrain',
                              title: '环境光照与声场配方',
                              filePath: 'world/terrainRecipe.json',
                              interfaceContract: 'JSON 对象：包含 biome, fogDensity, ambientLight, soundscape',
                              antInstruction: '输出废弃医院的环境光照与声场参数 JSON。'
                            },
                            {
                              id: 'task_topology',
                              title: '3D 医院室内连通拓扑',
                              filePath: 'world/interiorTopology.json',
                              interfaceContract: 'JSON 对象：包含 floors, rooms, corridors, escapeExit',
                              antInstruction: '构建大厅、手术室、档案室、药房与太平间的 3D 连通图。'
                            }
                          ]
                        },
                        {
                          id: 'dept_rules',
                          name: '核心法则快办组',
                          complexity: 'simple',
                          supervisorGoal: '产品经理直管：确保理智值与逃生判定逻辑准确无误',
                          tasks: [
                            {
                              id: 'task_rules',
                              title: '核心法则状态机',
                              filePath: 'core/worldRules.js',
                              interfaceContract: 'export class HospitalRules { tickSanity(dt, inDark); checkEscape(keys); }',
                              antInstruction: '编写 HospitalRules 类管理理智值与 3 份病历密码逃生判定。'
                            }
                          ]
                        },
                        {
                          id: 'dept_actors',
                          name: '角色与交互脚本部',
                          complexity: 'complex',
                          supervisorGoal: '保证角色巡逻配置与房间交互脚本 ID 严丝合缝',
                          tasks: [
                            {
                              id: 'task_cast',
                              title: '角色阵容与巡逻配置',
                              filePath: 'entities/castRoster.json',
                              interfaceContract: 'JSON 对象：包含 player, enemies, npcs',
                              antInstruction: '定义玩家与巡逻护士长的属性、速度与巡逻路径 JSON。'
                            },
                            {
                              id: 'task_script',
                              title: '交互触发器脚本',
                              filePath: 'scripts/interactionScript.js',
                              dependsOn: ['task_topology', 'task_rules'],
                              interfaceContract: 'export function triggerRoomEvent(roomId, state) {}',
                              antInstruction: '编写档案室查病历、药房拿镇定剂与大门解锁交互逻辑。'
                            }
                          ]
                        }
                      ]
                    }
              ),
              finishReason: 'stop'
            };
          }
        }

        const multimediaBlueprints: Record<string, { zh: Record<string, unknown>; en: Record<string, unknown> }> = {
          video_edit: {
            zh: {
              projectTitle: '短视频剪辑导演工作台',
              architectureSummary: '时间轴 EDL 与字幕轨直派员工快速成稿；可交互剪辑预览与导片工作台交由多媒体交互组组装交付。',
              sharedSchema: '分辨率: 1280x720@30fps | 片段ID: clip_intro, clip_feature, clip_outro | 转场: fade, dissolve, cut | 字幕编码: UTF-8 SRT',
              departments: [
                {
                  id: 'dept_video_edl',
                  name: '时间轴与字幕编辑组',
                  complexity: 'simple',
                  supervisorGoal: '确保 EDL 时间码与 SRT 字幕严格对齐无重叠',
                  tasks: [
                    {
                      id: 'task_video_edl',
                      title: '剪辑时间轴决策表 (EDL)',
                      filePath: 'studio/editTimeline.edl.json',
                      interfaceContract: 'JSON 对象：包含 fps, resolution, clips[], transitions[]',
                      antInstruction: '编排 3 段主视频入出点、转场与音轨增益配置 JSON。'
                    },
                    {
                      id: 'task_video_srt',
                      title: '同步双语 SRT 字幕轨',
                      filePath: 'studio/subtitles.srt',
                      interfaceContract: '标准 SRT 字幕格式，时间码严格递增',
                      antInstruction: '按时间轴切片编写精确到毫秒的 SRT 字幕轨。'
                    }
                  ]
                },
                {
                  id: 'dept_video_studio',
                  name: '剪辑预览与导片工坊部',
                  complexity: 'complex',
                  supervisorGoal: '保证浏览器时间轴预览、转场切换与 WebM 导片入口零报错可交互',
                  tasks: [
                    {
                      id: 'task_video_edit_html',
                      title: '可交互视频剪辑与导片导演台',
                      filePath: 'index.html',
                      dependsOn: ['task_video_edl', 'task_video_srt'],
                      interfaceContract: '支持 Canvas 时间轴播放、字幕叠加预览、转场切换与一键录制 WebM 导片的 HTML5 入口',
                      antInstruction: '编写可直接打开预览时间轴片段、切换转场与字幕并一键导出 WebM 的剪辑台 index.html。'
                    }
                  ]
                }
              ]
            },
            en: {
              projectTitle: 'Video Cut Director Workbench',
              architectureSummary: 'Timeline EDL and synced SRT captions dispatch directly; the interactive browser preview and WebM export studio builds atop them.',
              sharedSchema: 'Canvas: 1280x720@30fps | Clips: clip_intro, clip_feature, clip_outro | Transitions: fade, dissolve, cut | Captions: UTF-8 SRT',
              departments: [
                {
                  id: 'dept_video_edl',
                  name: 'Timeline & Subtitles Track',
                  complexity: 'simple',
                  supervisorGoal: 'Verify EDL timecodes and SRT subtitle alignment with zero overlaps',
                  tasks: [
                    {
                      id: 'task_video_edl',
                      title: 'Edit Decision List (EDL)',
                      filePath: 'studio/editTimeline.edl.json',
                      interfaceContract: 'JSON object with fps, resolution, clips[], transitions[]',
                      antInstruction: 'Author a 3-clip timeline EDL with transition types and audio gain keyframes.'
                    },
                    {
                      id: 'task_video_srt',
                      title: 'Synced SRT Subtitle Track',
                      filePath: 'studio/subtitles.srt',
                      interfaceContract: 'Standard SRT format with monotonic millisecond timestamps',
                      antInstruction: 'Author synced SRT subtitles matching every timeline segment.'
                    }
                  ]
                },
                {
                  id: 'dept_video_studio',
                  name: 'Interactive Cut & Export Studio',
                  complexity: 'complex',
                  supervisorGoal: 'Ensure live timeline canvas preview, transitions, and WebM export work cleanly offline',
                  tasks: [
                    {
                      id: 'task_video_edit_html',
                      title: 'Interactive Video Cut Director Studio',
                      filePath: 'index.html',
                      dependsOn: ['task_video_edl', 'task_video_srt'],
                      interfaceContract: 'HTML5 Canvas cut workbench with scrubbing, caption overlay, transition switcher, and WebM export',
                      antInstruction: 'Build index.html allowing live timeline playback, transition toggling, subtitle preview, and WebM recording.'
                    }
                  ]
                }
              ]
            }
          },
          video_prod: {
            zh: {
              projectTitle: '程序化动效短片制作工坊',
              architectureSummary: '先产出分镜导演脚本与镜头参数，再交付可在浏览器实时播放并一键录制 WebM 的动效引擎 index.html。',
              sharedSchema: '片长: 16s | 镜头: shot_opener, shot_metrics, shot_showcase, shot_outro | 配色: cyber_amber / midnight_cyan | 导出: WebM',
              departments: [
                {
                  id: 'dept_vp_script',
                  name: '分镜导演与镜头配置组',
                  complexity: 'simple',
                  supervisorGoal: '确保分镜节奏、镜头参数与主画面文案一致',
                  tasks: [
                    {
                      id: 'task_vp_storyboard',
                      title: '分镜导演脚本与节奏表',
                      filePath: 'studio/storyboardScript.md',
                      interfaceContract: 'Markdown 分镜脚本：含 4 个镜头景别、动效曲线与声效节点',
                      antInstruction: '编写 4 镜头新品动效短片的分镜导演脚本与声画同步点。'
                    },
                    {
                      id: 'task_vp_config',
                      title: '程序化动效镜头参数表',
                      filePath: 'studio/motionSceneConfig.json',
                      interfaceContract: 'JSON 对象：包含 durationSec, fps, palette, shots[]',
                      antInstruction: '定义每个镜头的起止时间、粒子密度与主标题动效参数。'
                    }
                  ]
                },
                {
                  id: 'dept_vp_engine',
                  name: '动效渲染与导片引擎部',
                  complexity: 'complex',
                  supervisorGoal: '保证实时 Canvas 动效流畅渲染并支持一键录制导出 WebM 成片',
                  tasks: [
                    {
                      id: 'task_vp_html',
                      title: '实时动效播放与 WebM 导片引擎',
                      filePath: 'index.html',
                      dependsOn: ['task_vp_storyboard', 'task_vp_config'],
                      interfaceContract: '支持 4 镜头实时动效播放、主题切换与一键录制 WebM 成片的 HTML5 入口',
                      antInstruction: '构建可在浏览器实时播放 4 镜头粒子动效并一键录制导出 WebM 成片的 index.html。'
                    }
                  ]
                }
              ]
            },
            en: {
              projectTitle: 'Procedural Motion Film Studio',
              architectureSummary: 'Delivers the director storyboard and motion scene parameters first, followed by a real-time browser playback and WebM export engine.',
              sharedSchema: 'Duration: 16s | Shots: shot_opener, shot_metrics, shot_showcase, shot_outro | Themes: cyber_amber / midnight_cyan | Export: WebM',
              departments: [
                {
                  id: 'dept_vp_script',
                  name: 'Storyboard & Scene Spec Track',
                  complexity: 'simple',
                  supervisorGoal: 'Ensure storyboard pacing and motion config align across all 4 shots',
                  tasks: [
                    {
                      id: 'task_vp_storyboard',
                      title: 'Director Storyboard & Audio Cues',
                      filePath: 'studio/storyboardScript.md',
                      interfaceContract: 'Markdown storyboard detailing 4 shots, easing curves, and SFX cues',
                      antInstruction: 'Write a 4-shot motion graphics storyboard with audio sync cues.'
                    },
                    {
                      id: 'task_vp_config',
                      title: 'Motion Scene Config JSON',
                      filePath: 'studio/motionSceneConfig.json',
                      interfaceContract: 'JSON object with durationSec, fps, palette, shots[]',
                      antInstruction: 'Specify shot timings, particle densities, and headline animation curves.'
                    }
                  ]
                },
                {
                  id: 'dept_vp_engine',
                  name: 'Motion Render & Capture Engine',
                  complexity: 'complex',
                  supervisorGoal: 'Verify smooth real-time Canvas animation and working WebM capture',
                  tasks: [
                    {
                      id: 'task_vp_html',
                      title: 'Live Motion Player & WebM Recorder',
                      filePath: 'index.html',
                      dependsOn: ['task_vp_storyboard', 'task_vp_config'],
                      interfaceContract: 'HTML5 Canvas motion graphics renderer with shot switching, themes, and WebM export',
                      antInstruction: 'Build index.html rendering a 4-shot procedural motion film with one-click WebM capture.'
                    }
                  ]
                }
              ]
            }
          },
          music_edit: {
            zh: {
              projectTitle: '波形剪辑与母带处理台',
              architectureSummary: '先固化母带响度与滤镜参数规范，再构建带波形可视化、裁切、淡入淡出与 WAV 导出的纯前端音频编辑台。',
              sharedSchema: '采样率: 44100Hz | 目标响度: -14 LUFS | 处理链: Trim -> FadeIn/Out -> 3-Band EQ -> Normalize | 导出: 16-bit PCM WAV',
              departments: [
                {
                  id: 'dept_me_spec',
                  name: '母带参数配方组',
                  complexity: 'simple',
                  supervisorGoal: '确保采样率、响度目标与淡入淡出默认值严谨合理',
                  tasks: [
                    {
                      id: 'task_me_spec',
                      title: '音频混音与母带配方',
                      filePath: 'studio/audioMasteringSpec.json',
                      interfaceContract: 'JSON 对象：包含 sampleRate, targetLufs, fadeInSec, fadeOutSec, eqPresets',
                      antInstruction: '输出播客与音乐通用的响度归一化与 EQ 母带处理参数 JSON。'
                    }
                  ]
                },
                {
                  id: 'dept_me_desk',
                  name: '波形剪辑处理台部',
                  complexity: 'complex',
                  supervisorGoal: '保证内置示例波形可视化、选区裁切、试听与 WAV 导出全部可用',
                  tasks: [
                    {
                      id: 'task_me_html',
                      title: '波形剪辑、降噪与 WAV 导出处理台',
                      filePath: 'index.html',
                      dependsOn: ['task_me_spec'],
                      interfaceContract: '带交互式波形画布、区间裁切、淡入淡出、响度归一化与标准 WAV 导出的 HTML5 工具',
                      antInstruction: '编写支持波形绘制、区间裁切、淡入淡出调节、试听与一键导出 WAV 的 index.html。'
                    }
                  ]
                }
              ]
            },
            en: {
              projectTitle: 'Waveform Editor & Mastering Desk',
              architectureSummary: 'Locks mastering DSP presets first, then builds an offline browser waveform trimmer with fade, normalization, and WAV export.',
              sharedSchema: 'SampleRate: 44100Hz | Target: -14 LUFS | Chain: Trim -> Fade -> 3-Band EQ -> Normalize | Export: 16-bit PCM WAV',
              departments: [
                {
                  id: 'dept_me_spec',
                  name: 'Mastering Spec Track',
                  complexity: 'simple',
                  supervisorGoal: 'Verify sample rate, LUFS target, and EQ defaults are production-ready',
                  tasks: [
                    {
                      id: 'task_me_spec',
                      title: 'Audio Mixing & Mastering Recipe',
                      filePath: 'studio/audioMasteringSpec.json',
                      interfaceContract: 'JSON object with sampleRate, targetLufs, fadeInSec, fadeOutSec, eqPresets',
                      antInstruction: 'Author audio mastering, fade, and EQ preset parameters in JSON.'
                    }
                  ]
                },
                {
                  id: 'dept_me_desk',
                  name: 'Waveform Workbench Dept',
                  complexity: 'complex',
                  supervisorGoal: 'Ensure built-in waveform rendering, trim handles, auditioning, and WAV export work cleanly',
                  tasks: [
                    {
                      id: 'task_me_html',
                      title: 'Waveform Trimmer & WAV Mastering Desk',
                      filePath: 'index.html',
                      dependsOn: ['task_me_spec'],
                      interfaceContract: 'HTML5 Canvas waveform editor with region trim, fade, normalize, playback, and WAV export',
                      antInstruction: 'Build index.html with interactive waveform display, trim/fade/normalize controls, and WAV export.'
                    }
                  ]
                }
              ]
            }
          },
          music_prod: {
            zh: {
              projectTitle: '多轨编曲与浏览器合成工作站',
              architectureSummary: '先编排曲式和弦与四轨音序数据，再交付可实时试听、调 BPM/轨音量并导出 WAV 的多轨合成台 index.html。',
              sharedSchema: 'BPM: 92 | 调式: C Minor | 音轨: drums, bass, lead, pad | 步进数: 16 | 导出: 16-bit WAV',
              departments: [
                {
                  id: 'dept_mp_score',
                  name: '曲式和弦编排组',
                  complexity: 'simple',
                  supervisorGoal: '确保和弦进行、音高频率与 16 步进节奏表完整和谐',
                  tasks: [
                    {
                      id: 'task_mp_score',
                      title: '曲式结构与四轨和弦音序表',
                      filePath: 'studio/arrangementScore.json',
                      interfaceContract: 'JSON 对象：包含 bpm, key, chords[], tracks{drums, bass, lead, pad}',
                      antInstruction: '编写 Lo-Fi/Synthwave 风格四轨 16 步进编曲与和弦进行 JSON。'
                    }
                  ]
                },
                {
                  id: 'dept_mp_synth',
                  name: '多轨音序合成台部',
                  complexity: 'complex',
                  supervisorGoal: '确保浏览器实时 WebAudio 发声、BPM/轨音量调节与离线 WAV 渲染无报错',
                  tasks: [
                    {
                      id: 'task_mp_html',
                      title: '浏览器多轨编曲合成与 WAV 导片台',
                      filePath: 'index.html',
                      dependsOn: ['task_mp_score'],
                      interfaceContract: '带 16 步进可视化音序画布、BPM/轨音量控制、实时试听与 WAV 导出的 HTML5 工作站',
                      antInstruction: '构建可实时播放四轨音序、调节 BPM/各轨音量并一键渲染导出 .wav 的 index.html。'
                    }
                  ]
                }
              ]
            },
            en: {
              projectTitle: 'Multi-Track Sequencer & Synth Studio',
              architectureSummary: 'Authors the chord progression and 4-track pattern score first, then builds a playable browser synthesizer with offline WAV bounce.',
              sharedSchema: 'BPM: 92 | Key: C Minor | Tracks: drums, bass, lead, pad | Steps: 16 | Export: 16-bit WAV',
              departments: [
                {
                  id: 'dept_mp_score',
                  name: 'Arrangement & Chord Track',
                  complexity: 'simple',
                  supervisorGoal: 'Ensure chord voicings and 16-step track patterns are musically cohesive',
                  tasks: [
                    {
                      id: 'task_mp_score',
                      title: 'Song Form & 4-Track Step Score',
                      filePath: 'studio/arrangementScore.json',
                      interfaceContract: 'JSON object with bpm, key, chords[], tracks{drums, bass, lead, pad}',
                      antInstruction: 'Author a 4-track 16-step Lo-Fi/Synthwave arrangement and chord JSON.'
                    }
                  ]
                },
                {
                  id: 'dept_mp_synth',
                  name: 'Browser Synth Workstation Dept',
                  complexity: 'complex',
                  supervisorGoal: 'Verify procedural WebAudio playback, live BPM/gain controls, and WAV export',
                  tasks: [
                    {
                      id: 'task_mp_html',
                      title: 'Multi-Track Browser Synth & WAV Studio',
                      filePath: 'index.html',
                      dependsOn: ['task_mp_score'],
                      interfaceContract: 'HTML5 Canvas step sequencer & procedural synth with live audition and WAV export',
                      antInstruction: 'Build index.html with 4-track live playback, BPM/mix controls, and one-click WAV bounce.'
                    }
                  ]
                }
              ]
            }
          },
          image_edit: {
            zh: {
              projectTitle: '图片非破坏性精修与合成台',
              architectureSummary: '先输出调色滤镜预设表，再交付支持本地拖入、滤镜精修、裁切水印与高清 PNG/WebP 导出的网页精修台。',
              sharedSchema: '滤镜管线: brightness, contrast, saturation, hue, vignette | 预设: original, cinema, neon, bw_film | 导出: PNG / WebP',
              departments: [
                {
                  id: 'dept_ie_preset',
                  name: '调色滤镜预设组',
                  complexity: 'simple',
                  supervisorGoal: '保证滤镜参数范围与预设曲线合理',
                  tasks: [
                    {
                      id: 'task_ie_preset',
                      title: '非破坏性调色滤镜预设配方',
                      filePath: 'studio/retouchPreset.json',
                      interfaceContract: 'JSON 对象：包含 presets[], defaultCropRatio, watermarkDefaults',
                      antInstruction: '定义电影感、复古胶片与赛博霓虹等调色滤镜参数预设 JSON。'
                    }
                  ]
                },
                {
                  id: 'dept_ie_studio',
                  name: '精修与图层合成部',
                  complexity: 'complex',
                  supervisorGoal: '确保本地图片载入、实时滤镜、水印叠加与 PNG/WebP 导出全部可用',
                  tasks: [
                    {
                      id: 'task_ie_html',
                      title: '图片精修、滤镜裁切与导出工作台',
                      filePath: 'index.html',
                      dependsOn: ['task_ie_preset'],
                      interfaceContract: '内置示例图像、支持拖入本地图、实时调色滤镜/水印与 PNG/WebP 导出的 HTML5 入口',
                      antInstruction: '编写支持实时调色滑块、预设切换、水印叠加与高清 PNG/WebP 导出的精修台 index.html。'
                    }
                  ]
                }
              ]
            },
            en: {
              projectTitle: 'Non-Destructive Image Retouch Studio',
              architectureSummary: 'Delivers grading presets first, then builds an offline browser image editor with live filters, watermark layers, and PNG/WebP export.',
              sharedSchema: 'Pipeline: brightness, contrast, saturation, hue, vignette | Presets: original, cinema, neon, bw_film | Export: PNG / WebP',
              departments: [
                {
                  id: 'dept_ie_preset',
                  name: 'Color Grading Preset Track',
                  complexity: 'simple',
                  supervisorGoal: 'Verify filter parameter ranges and preset looks are balanced',
                  tasks: [
                    {
                      id: 'task_ie_preset',
                      title: 'Non-Destructive Filter Presets',
                      filePath: 'studio/retouchPreset.json',
                      interfaceContract: 'JSON object with presets[], defaultCropRatio, watermarkDefaults',
                      antInstruction: 'Author cinematic, film, and neon color grading presets in JSON.'
                    }
                  ]
                },
                {
                  id: 'dept_ie_studio',
                  name: 'Retouch & Compositing Studio Dept',
                  complexity: 'complex',
                  supervisorGoal: 'Ensure built-in sample rendering, live filter sliders, watermark layer, and PNG/WebP export work cleanly',
                  tasks: [
                    {
                      id: 'task_ie_html',
                      title: 'Image Retouch, Filter & Export Studio',
                      filePath: 'index.html',
                      dependsOn: ['task_ie_preset'],
                      interfaceContract: 'HTML5 Canvas retouch studio with live filter sliders, presets, watermark, and PNG/WebP download',
                      antInstruction: 'Build index.html with sample artwork, local file upload, live filters, watermark toggle, and PNG/WebP export.'
                    }
                  ]
                }
              ]
            }
          },
          image_prod: {
            zh: {
              projectTitle: '视觉海报与参数化图像创作工坊',
              architectureSummary: '先输出视觉创意规范与色板体系，再交付可实时改文案/画幅/构图并一键导出高清 PNG/SVG 的海报创作工坊。',
              sharedSchema: '画幅: 3:4 / 2:3 / 16:9 | 色板: obsidian_gold, aurora_cyan, coral_studio | 导出: PNG / SVG',
              departments: [
                {
                  id: 'dept_ip_spec',
                  name: '视觉创意与版式规范组',
                  complexity: 'simple',
                  supervisorGoal: '确保色板体系、字体层级与安全留白规范清晰落地',
                  tasks: [
                    {
                      id: 'task_ip_spec',
                      title: '视觉海报创意与版式规范',
                      filePath: 'studio/posterDesignSpec.md',
                      interfaceContract: 'Markdown 规范：含画幅栅格、主副色板、排版层级与视觉构图指南',
                      antInstruction: '撰写品牌主视觉与社媒海报的版式栅格、色板与构图规范。'
                    }
                  ]
                },
                {
                  id: 'dept_ip_studio',
                  name: '参数化海报创作工坊部',
                  complexity: 'complex',
                  supervisorGoal: '保证实时调参渲染现代感视觉海报并一键导出高清 PNG 与矢量 SVG',
                  tasks: [
                    {
                      id: 'task_ip_html',
                      title: '可调参 SVG/Canvas 视觉海报创作工坊',
                      filePath: 'index.html',
                      dependsOn: ['task_ip_spec'],
                      interfaceContract: '支持标题实时编辑、画幅/色板/图形种子切换并一键导出高清 PNG/SVG 的 HTML5 创作工坊',
                      antInstruction: '编写支持实时编辑海报文案、切换色板与几何构图种子并一键导出 PNG/SVG 的 index.html。'
                    }
                  ]
                }
              ]
            },
            en: {
              projectTitle: 'Parametric Poster & Visual Creation Studio',
              architectureSummary: 'Establishes the visual creative spec and color system first, then delivers a live parametric poster studio with HD PNG/SVG export.',
              sharedSchema: 'Aspects: 3:4 / 2:3 / 16:9 | Palettes: obsidian_gold, aurora_cyan, coral_studio | Export: PNG / SVG',
              departments: [
                {
                  id: 'dept_ip_spec',
                  name: 'Visual Creative Spec Track',
                  complexity: 'simple',
                  supervisorGoal: 'Ensure grid geometry, color tokens, and typographic hierarchy are crisp',
                  tasks: [
                    {
                      id: 'task_ip_spec',
                      title: 'Visual Poster Creative Specification',
                      filePath: 'studio/posterDesignSpec.md',
                      interfaceContract: 'Markdown spec covering grids, color palettes, typography hierarchy, and focal layout',
                      antInstruction: 'Write the brand poster creative specification with palette tokens and grid rules.'
                    }
                  ]
                },
                {
                  id: 'dept_ip_studio',
                  name: 'Parametric Poster Studio Dept',
                  complexity: 'complex',
                  supervisorGoal: 'Verify real-time poster rendering, theme/seed controls, and HD PNG/SVG export',
                  tasks: [
                    {
                      id: 'task_ip_html',
                      title: 'Parametric SVG/Canvas Poster Studio',
                      filePath: 'index.html',
                      dependsOn: ['task_ip_spec'],
                      interfaceContract: 'HTML5 Canvas/SVG poster studio with live headline/theme/seed controls and PNG/SVG downloads',
                      antInstruction: 'Build index.html allowing live poster copy, palette, and layout seed adjustments with HD PNG/SVG export.'
                    }
                  ]
                }
              ]
            }
          }
        };

        if (!isIncremental && multimediaBlueprints[dimensionKey]) {
          const localizedBp = multimediaBlueprints[dimensionKey][isEn ? 'en' : 'zh'];
          return {
            text: JSON.stringify(localizedBp),
            finishReason: 'stop'
          };
        }

        if (isIncremental) {
          const mNum = milestoneIndex + 1;
          const isCodeDomain =
            dimensionKey === 'game_3d' ||
            dimensionKey === 'software_dev' ||
            dimensionKey === 'data_analysis' ||
            Boolean(multimediaBlueprints[dimensionKey]);
          const extPath = isCodeDomain ? `modules/milestone_${mNum}_extension.js` : `docs/0${mNum + 2}_milestone_${mNum}_extension.md`;
          return {
            text: JSON.stringify({
              projectTitle: ctx.existingTitle || (isEn ? 'Incremental Delivery Project' : '增量演进项目'),
              architectureSummary: isEn
                ? `Milestone M${mNum} incremental extension built cleanly atop frozen foundation modules.`
                : `里程碑 M${mNum} 增量扩展：在已冻结核心成品之上新增独立模块，零破坏前序契约。`,
              sharedSchema: ctx.existingSchema || '',
              departments: [
                {
                  id: `dept_m${mNum}`,
                  name: isEn ? `Milestone M${mNum} Expansion Track` : `里程碑 M${mNum} 增量扩展组`,
                  complexity: 'simple',
                  supervisorGoal: isEn ? `Verify M${mNum} module aligns with frozen contracts` : `确保 M${mNum} 增量模块与前序冻结契约完全对齐`,
                  tasks: [
                    {
                      id: `task_m${mNum}_ext`,
                      title: milestone?.title || (isEn ? `M${mNum} Incremental Module` : `M${mNum} 增量扩展模块`),
                      filePath: extPath,
                      dependsOn: [],
                      refFiles: [],
                      interfaceContract: isCodeDomain
                        ? `export function initMilestone${mNum}(state) { return state; }`
                        : isEn
                        ? `Markdown incremental playbook for milestone M${mNum}`
                        : `里程碑 M${mNum} 增量扩展与落地细则 Markdown 文档`,
                      antInstruction: milestone?.goal || (isEn ? `Deliver milestone M${mNum} expansion module.` : `完整落实里程碑 M${mNum} 增量目标。`)
                    }
                  ]
                }
              ]
            }),
            finishReason: 'stop'
          };
        }

        if (isEn) {
          const shortTopic = this._extractCleanTopic(userGoal, 'Product Launch & Quarterly Growth Plan', 56);
          return {
            text: JSON.stringify({
              projectTitle: `Execution Plan: ${shortTopic}`,
              architectureSummary: 'The straightforward launch checklist routes directly to workers, while the multi-part master strategy and presentation deck route through a department supervisor before final PM review.',
              sharedSchema: 'Horizon: 30 Days | Phases: Preparation (Days 1-7), Launch Surge (Days 8-20), Review & Scale (Days 21-30) | Budget Split: 50% Content / 30% Paid / 20% Reserve',
              departments: [
                {
                  id: 'dept_plan',
                  name: 'Strategy & Campaign Department',
                  complexity: 'complex',
                  supervisorGoal: 'Ensure timeline, budget allocation, KPIs, and campaign messaging are cohesive and actionable',
                  tasks: [
                    {
                      id: 'task_plan_main',
                      title: 'Master Execution Plan & Budget Schedule',
                      filePath: 'docs/01_master_execution_plan.md',
                      interfaceContract: 'Markdown doc with objectives, 3-phase timeline table, budget split, and KPIs',
                      antInstruction: 'Write an actionable 30-day execution plan with owners, milestones, and measurable KPIs.'
                    },
                    {
                      id: 'task_plan_promo',
                      title: 'Executive Slide Deck Outline & Campaign Copy',
                      filePath: 'docs/02_campaign_and_deck_outline.md',
                      dependsOn: ['task_plan_main'],
                      interfaceContract: 'Markdown doc with 6-slide presentation structure and social launch copy',
                      antInstruction: 'Create a slide-by-slide executive outline and high-conversion launch copy aligned with the master plan.'
                    }
                  ]
                },
                {
                  id: 'dept_checklist',
                  name: 'Launch Readiness Direct Track',
                  complexity: 'simple',
                  supervisorGoal: 'Deliver a crisp, ready-to-use pre-launch checklist and contingency playbook',
                  tasks: [
                    {
                      id: 'task_risk_list',
                      title: 'Launch Checklist & Contingency Playbook',
                      filePath: 'docs/03_launch_checklist_and_risk_plan.md',
                      interfaceContract: 'Markdown checklist with pre-launch checks and rapid contingency actions',
                      antInstruction: 'Author a practical pre-launch verification checklist and operational fallback rules.'
                    }
                  ]
                }
              ]
            }),
            finishReason: 'stop'
          };
        }

        const shortTopic = this._extractCleanTopic(userGoal, '新品发布会与季度增长落地方案', 36);
        return {
          text: JSON.stringify({
            projectTitle: `全能执行全案：${shortTopic}`,
            architectureSummary: '按金字塔机制分工：简单的「执行Checklist」由产品经理直发普通员工秒出；复杂的「总体策划与宣发大纲」交给部门主管细化把关后再汇总终审。',
            sharedSchema: '项目周期: 30天 | 阶段: 筹备期(第1~7天) / 爆发期(第8~20天) / 复盘期(第21~30天) | 预算口径: 内容种草50% / 信息流投放30% / 活动与备用金20%',
            departments: [
              {
                id: 'dept_plan',
                name: '总体策划与宣发部',
                complexity: 'complex',
                supervisorGoal: '确保方案逻辑闭环、预算排期可执行、宣发卖点接地气',
                tasks: [
                  {
                    id: 'task_plan_main',
                    title: '总执行方案与排期预算表',
                    filePath: 'docs/01_总体执行方案.md',
                    interfaceContract: 'Markdown 文档：含核心目标、三阶段排期表、预算明细与量化 KPI',
                    antInstruction: '写出拿来就能照着干的完整执行方案，带具体时间节点和责任分工。'
                  },
                  {
                    id: 'task_plan_promo',
                    title: 'PPT 逐页大纲与传播文案',
                    filePath: 'docs/02_宣发与PPT大纲.md',
                    dependsOn: ['task_plan_main'],
                    interfaceContract: 'Markdown 文档：含 6 页核心 PPT 结构与高转化传播文案',
                    antInstruction: '按“痛点-方案-亮点-案例-行动号召”写出汇报 PPT 逐页脚本与宣传文案。'
                  }
                ]
              },
              {
                id: 'dept_checklist',
                name: '落地清单直通组',
                complexity: 'simple',
                supervisorGoal: '简单明确，产品经理直发普通员工快速输出',
                tasks: [
                  {
                    id: 'task_risk_list',
                    title: '执行自查清单与风险预案',
                    filePath: 'docs/03_落地Checklist与风险预案.md',
                    interfaceContract: 'Markdown 清单：含上线前必查项及突发情况应急预案',
                    antInstruction: '整理打勾即用的执行 Checklist 及常见问题应急处理方案。'
                  }
                ]
              }
            ]
          }),
          finishReason: 'stop'
        };
      }

      /** 模拟普通员工产出纯净交付物，并在指定长文件中演示无损接力续写 */
      static async mockAntExecution(
        rec: { id?: string; title?: string; filePath?: string },
        { baton, contSymbol, doneSymbol }: { baton: number; contSymbol: string; doneSymbol: string },
        lang?: string
      ): Promise<SimulationTextResponse> {
        await this.delay(520 + Math.floor(Math.random() * 260));
        const isEn = this._isEnglish(lang);

        if (rec.filePath === 'world/interiorTopology.json') {
          if (isEn) {
            if (baton === 1) {
              const p1 = `{
  "buildingName": "St. Mary Abandoned Hospital - 1F",
  "gridUnitMeters": 2.0,
  "floors": 1,
  "rooms": [
    { "id": "lobby", "name": "Main Lobby", "bounds": [0, 0, 12, 10], "doors": ["corridor_west", "escape_gate"], "spawnPoint": [6, 2] },
    { "id": "archive", "name": "Medical Records Archive", "bounds": [-10, 6, 8, 8], "doors": ["corridor_west"], "clueCode": "409" },
${contSymbol}`;
              return { text: p1, finishReason: 'length' };
            }
            const p2 = `    { "id": "pharmacy", "name": "Abandoned Pharmacy", "bounds": [12, 6, 8, 8], "doors": ["corridor_east"], "loot": ["sedative_kit"] },
    { "id": "operating", "name": "Central Operating Room", "bounds": [0, 14, 12, 10], "doors": ["corridor_west", "corridor_east"], "clueCode": "712" },
    { "id": "morgue", "name": "Basement Morgue Entrance", "bounds": [14, 16, 10, 8], "doors": ["corridor_east"], "clueCode": "083" }
  ],
  "corridors": [
    { "id": "corridor_west", "connects": ["lobby", "archive", "operating"], "width": 2.8, "flickerLights": true },
    { "id": "corridor_east", "connects": ["lobby", "pharmacy", "operating", "morgue"], "width": 2.8, "flickerLights": true }
  ],
  "escapeExit": { "roomId": "lobby", "door": "escape_gate", "requiredClues": 3 }
}
${doneSymbol}`;
            return { text: p2, finishReason: 'stop' };
          }

          if (baton === 1) {
            const p1 = `{
  "buildingName": "圣玛丽废弃精神医院 - 1F",
  "gridUnitMeters": 2.0,
  "floors": 1,
  "rooms": [
    { "id": "lobby", "name": "门诊大厅", "bounds": [0, 0, 12, 10], "doors": ["corridor_west", "escape_gate"], "spawnPoint": [6, 2] },
    { "id": "archive", "name": "病历档案室", "bounds": [-10, 6, 8, 8], "doors": ["corridor_west"], "clueCode": "409" },
${contSymbol}`;
            return { text: p1, finishReason: 'length' };
          }
          const p2 = `    { "id": "pharmacy", "name": "废弃药房", "bounds": [12, 6, 8, 8], "doors": ["corridor_east"], "loot": ["sedative_kit"] },
    { "id": "operating", "name": "中心手术室", "bounds": [0, 14, 12, 10], "doors": ["corridor_west", "corridor_east"], "clueCode": "712" },
    { "id": "morgue", "name": "地下太平间入口", "bounds": [14, 16, 10, 8], "doors": ["corridor_east"], "clueCode": "083" }
  ],
  "corridors": [
    { "id": "corridor_west", "connects": ["lobby", "archive", "operating"], "width": 2.8, "flickerLights": true },
    { "id": "corridor_east", "connects": ["lobby", "pharmacy", "operating", "morgue"], "width": 2.8, "flickerLights": true }
  ],
  "escapeExit": { "roomId": "lobby", "door": "escape_gate", "requiredClues": 3 }
}
${doneSymbol}`;
          return { text: p2, finishReason: 'stop' };
        }

        if (rec.filePath === 'world/terrainRecipe.json') {
          return {
            text: JSON.stringify(
              {
                biome: 'abandoned_asylum_night',
                fogDensity: 0.065,
                fogColor: '#0b1016',
                ambientLight: { color: '#1e293b', intensity: 0.32 },
                floorMaterial: { roughness: 0.88, wetness: 0.25, decals: ['cracked_tile', 'rust_stain'] },
                soundscape: ['distant_fluorescent_hum', 'rain_on_roof', 'metal_creak']
              },
              null,
              2
            ) + `\n${doneSymbol}`,
            finishReason: 'stop'
          };
        }

        if (rec.filePath === 'core/worldRules.js') {
          const headerComment = isEn
            ? 'Abandoned hospital core sanity and escape state machine'
            : '废弃医院核心法则状态机';
          return {
            text: `/**
 * ${headerComment}
 */
export class HospitalRules {
  constructor() {
    this.sanity = 100;
    this.battery = 100;
    this.collectedClues = new Set();
    this.escaped = false;
  }

  tickSanity(dt, inDark) {
    const drain = inDark ? 2.4 : -0.8;
    this.sanity = Math.max(0, Math.min(100, this.sanity - drain * dt));
    return this.sanity;
  }

  checkEscape(keys = []) {
    keys.forEach(k => this.collectedClues.add(k));
    this.escaped = this.collectedClues.size >= 3 && this.sanity > 0;
    return this.escaped;
  }
}
${doneSymbol}`,
            finishReason: 'stop'
          };
        }

        if (rec.filePath === 'entities/castRoster.json') {
          return {
            text: JSON.stringify(
              {
                player: { hp: 100, walkSpeed: 2.6, sprintSpeed: 4.5, flashlightRange: 14 },
                enemies: [
                  {
                    id: 'head_nurse',
                    name: isEn ? 'Patrolling Head Nurse' : '巡逻护士长',
                    speed: 3.1,
                    visionRadius: 11,
                    hearingRadius: 15,
                    patrolWaypoints: ['lobby', 'corridor_west', 'operating', 'corridor_east']
                  }
                ],
                npcs: [
                  {
                    id: 'radio_voice',
                    name: isEn ? 'Unknown Radio Voice' : '未知对讲机声音',
                    role: 'hint_provider'
                  }
                ]
              },
              null,
              2
            ) + `\n${doneSymbol}`,
            finishReason: 'stop'
          };
        }

        if (rec.filePath === 'scripts/interactionScript.js') {
          if (isEn) {
            return {
              text: `/**
 * 3D hospital room interaction trigger script
 */
export function triggerRoomEvent(roomId, state) {
  if (!state) return { ok: false, message: 'Invalid state' };
  if (roomId === 'archive') {
    return { ok: true, clue: '409', message: 'You found the first record code in the dusty filing cabinet: 409' };
  }
  if (roomId === 'pharmacy') {
    state.sanity = Math.min(100, (state.sanity || 60) + 25);
    return { ok: true, item: 'sedative_kit', message: 'Picked up sedative kit; sanity restored +25' };
  }
  if (roomId === 'lobby' && (state.cluesCount || 0) >= 3) {
    return { ok: true, escaped: true, message: 'All three record codes verified; the exit gate unlocks and you escape!' };
  }
  return { ok: true, message: 'You searched room [' + roomId + ']; an eerie silence fills the corridor.' };
}
${doneSymbol}`,
              finishReason: 'stop'
            };
          }

          return {
            text: `/**
 * 3D 医院交互触发器脚本
 */
export function triggerRoomEvent(roomId, state) {
  if (!state) return { ok: false, message: '无效状态' };
  if (roomId === 'archive') {
    return { ok: true, clue: '409', message: '你在积灰病历柜中找到了第一段密码：409' };
  }
  if (roomId === 'pharmacy') {
    state.sanity = Math.min(100, (state.sanity || 60) + 25);
    return { ok: true, item: 'sedative_kit', message: '拾取镇定剂，理智值恢复 +25' };
  }
  if (roomId === 'lobby' && (state.cluesCount || 0) >= 3) {
    return { ok: true, escaped: true, message: '三段病历密码输入正确，铁门解锁，成功逃生！' };
  }
  return { ok: true, message: '你搜查了房间 [' + roomId + ']，周围寂静得令人发毛...' };
}
${doneSymbol}`,
            finishReason: 'stop'
          };
        }

        if (rec.filePath === 'docs/01_master_execution_plan.md') {
          if (baton === 1) {
            return {
              text: `# Master Execution Plan & Budget Schedule\n\n## 1. Core Business Objectives\n- Drive multi-channel launch momentum within 30 days and lift qualified lead conversion by 25%+.\n- Assign every deliverable a clear owner, due date, and measurable KPI.\n\n## 2. Three-Phase Timeline\n| Phase | Window | Key Actions | Owner |\n| :--- | :--- | :--- | :--- |\n| Preparation | Days 1-7 | Finalize key visuals, publish landing page, run seed-user beta | Strategy + Design |\n${contSymbol}`,
              finishReason: 'length'
            };
          }
          return {
            text: `| Launch Surge | Days 8-20 | Creator seeding, community challenge, and live showcase | Growth + Paid Media |\n| Review & Scale | Days 21-30 | Cohort attribution review, retargeting wave, and SOP handover | Program Lead |\n\n## 3. Budget Allocation & KPIs\n- Content Seeding 50% / Paid Acquisition 30% / Incentives & Contingency 20%\n- Review channel ROI weekly and reallocate spend below target efficiency.\n${doneSymbol}`,
            finishReason: 'stop'
          };
        }

        if (rec.filePath === 'docs/02_campaign_and_deck_outline.md') {
          return {
            text: `# Executive Slide Deck Outline & Campaign Copy\n\n## Core 6-Slide Presentation Flow\n1. Cover: One-sentence value proposition quantifying revenue lift or hours saved\n2. Current Bottlenecks: Three frontline data points exposing workflow friction\n3. Core Playbook: Three repeatable pillars driving measurable impact\n4. Schedule & Ownership: Clear delivery milestones and accountable owners\n5. ROI Scenarios: Conservative, baseline, and upside return projections\n6. Decisions Needed: Budget sign-off and cross-functional support checklist\n\n## Social & Community Launch Copy\n> Stop burning late nights on manual prep. This streamlined playbook turns a 3-day workflow into 2 focused hours—reply "PLAN" to grab the starter kit.\n${doneSymbol}`,
            finishReason: 'stop'
          };
        }

        if (rec.filePath === 'docs/03_launch_checklist_and_risk_plan.md') {
          return {
            text: `# Launch Readiness Checklist & Risk Mitigation Plan\n\n## Pre-Launch Checklist\n- [ ] Verify all campaign landing links on both mobile and desktop browsers\n- [ ] Confirm budget sign-off and cross-team approvals with zero blockers\n- [ ] Sync customer support scripts and FAQ responses with frontline leads\n\n## Contingency Playbook\n1. **Traffic Spike & Latency**: Keep a static fallback landing page and backup lead-capture form ready.\n2. **Channel Moderation Hold**: Prepare pre-approved compliant copy variants for a 15-minute swap.\n${doneSymbol}`,
            finishReason: 'stop'
          };
        }

        if (rec.filePath === 'docs/01_总体执行方案.md') {
          if (baton === 1) {
            return {
              text: `# 总体执行方案与排期预算表\n\n## 一、核心业务目标\n- 30 天内完成全渠道声量引爆，线索转化率提升 25% 以上。\n- 所有动作拆解到天，明确责任人与量化交付口径。\n\n## 二、三阶段执行排期\n| 阶段 | 时间 | 核心动作 | 负责人 |\n| :--- | :--- | :--- | :--- |\n| 筹备期 | 第1~7天 | 确定主视觉、落地页搭建、种子用户内测 | 策划+设计 |\n${contSymbol}`,
              finishReason: 'length'
            };
          }
          return {
            text: `| 爆发期 | 第8~20天 | 头部KOL种草 + 社群裂变打卡 + 直播专场 | 运营+投放 |\n| 复盘期 | 第21~30天 | 数据复盘、高意向客户二轮转化、SOP沉淀 | 项目负责人 |\n\n## 三、预算分配与量化 KPI\n- 内容种草 50% / 信息流投放 30% / 活动福利与备用金 20%\n- 按周复盘各渠道 ROI，低于基线及时调整投放权重。\n${doneSymbol}`,
            finishReason: 'stop'
          };
        }

        if (rec.filePath === 'docs/02_宣发与PPT大纲.md') {
          return {
            text: `# 汇报 PPT 逐页大纲与传播文案\n\n## PPT 核心 6 页结构\n1. 封面：一句话讲清本次项目能帮公司多赚/省多少钱\n2. 现状痛点：用 3 个真实一线数据直击老办法的瓶颈\n3. 破局方案：新打法的核心三板斧\n4. 排期与分工：谁在什么时间交什么货\n5. 投入产出测算：保守/正常/乐观三档 ROI\n6. 需老板拍板事项：预算审批与跨部门支持清单\n\n## 朋友圈/社群爆款短文案\n> 别再熬夜手动整理了！这套新打法把 3 天活压缩到 2 小时，评论区扣「方案」直接拿走模板。\n${doneSymbol}`,
            finishReason: 'stop'
          };
        }

        if (rec.filePath === 'docs/03_落地Checklist与风险预案.md') {
          return {
            text: `# 落地自查 Checklist 与风险预案\n\n## 上线前必查清单\n- [ ] 核心物料链接在手机/电脑双端实测可打开\n- [ ] 预算与审批流已走完，无卡点\n- [ ] 客服话术与常见问答 FAQ 已同步一线\n\n## 突发风险应急预案\n1. **流量暴涨服务器卡顿**：提前准备静态兜底页与备用表单链接。\n2. **核心渠道审核未过**：准备 B 版合规替代文案，15 分钟内无缝切换。\n${doneSymbol}`,
            finishReason: 'stop'
          };
        }

        if (rec.filePath === 'studio/editTimeline.edl.json') {
          return {
            text: JSON.stringify(
              {
                fps: 30,
                resolution: '1280x720',
                clips: [
                  { id: 'clip_intro', title: isEn ? 'Opening Hook' : '开场抓眼球镜头', startSec: 0, endSec: 5, transitionOut: 'dissolve' },
                  { id: 'clip_feature', title: isEn ? 'Core Highlight Demo' : '核心亮点演示', startSec: 5, endSec: 12, transitionOut: 'fade' },
                  { id: 'clip_outro', title: isEn ? 'Call-to-Action Slate' : '收尾定版与引导', startSec: 12, endSec: 16, transitionOut: 'cut' }
                ],
                audioMasterGainDb: -1.5
              },
              null,
              2
            ) + `\n${doneSymbol}`,
            finishReason: 'stop'
          };
        }

        if (rec.filePath === 'studio/subtitles.srt') {
          return {
            text: (isEn
              ? `1\n00:00:00,200 --> 00:00:04,800\nDirect your entire creative pipeline in one workspace.\n\n2\n00:00:05,100 --> 00:00:11,600\nTrim timelines, apply smooth transitions, and burn crisp captions.\n\n3\n00:00:12,000 --> 00:00:15,800\nExport ready-to-share WebM or drive FFmpeg directly.\n`
              : `1\n00:00:00,200 --> 00:00:04,800\n一站式总导演视角，掌控完整视频剪辑流水线。\n\n2\n00:00:05,100 --> 00:00:11,600\n精准编排时间轴入出点、转场与同步双语字幕轨。\n\n3\n00:00:12,000 --> 00:00:15,800\n一键浏览器导片，或联动 FFmpeg MCP 实操转码。\n`) + doneSymbol,
            finishReason: 'stop'
          };
        }

        if (rec.filePath === 'studio/storyboardScript.md') {
          return {
            text: (isEn
              ? `# Procedural Motion Film Storyboard\n\n## Shot Breakdown (16s @ 30fps)\n1. **Shot 1 (0–4s) · Opener**: Dark kinetic grid zoom-in with glowing amber headline reveal.\n2. **Shot 2 (4–8s) · Metrics**: Three animated metric rings rising with synth pluck cues.\n3. **Shot 3 (8–12s) · Showcase**: Orbital particle wave morphing into product silhouette.\n4. **Shot 4 (12–16s) · End Slate**: Clean brand lockup with subtle pulse and WebM export readiness.\n`
              : `# 程序化动效短片分镜导演脚本\n\n## 镜头节奏表（16 秒 · 30fps）\n1. **镜头 1（0~4s）· 震撼开场**：深色光网格推进，琥珀金主标题缓动浮现。\n2. **镜头 2（4~8s）· 核心卖点**：三组发光数据圆环逐帧攀升，叠加清脆合成音效。\n3. **镜头 3（8~12s）· 粒子转场**：高密度光粒波浪汇聚勾勒主体视觉焦点。\n4. **镜头 4（12~16s）· 定版收尾**：品牌标识居中定格，呼吸光晕收束完成导片。\n`) + doneSymbol,
            finishReason: 'stop'
          };
        }

        if (rec.filePath === 'studio/motionSceneConfig.json') {
          return {
            text: JSON.stringify(
              {
                durationSec: 16,
                fps: 30,
                palette: { bg: '#070b14', accent: '#f59e0b', secondary: '#38bdf8' },
                shots: [
                  { id: 'shot_opener', start: 0, end: 4, particles: 48, easing: 'easeOutCubic' },
                  { id: 'shot_metrics', start: 4, end: 8, particles: 64, easing: 'easeInOutQuart' },
                  { id: 'shot_showcase', start: 8, end: 12, particles: 96, easing: 'easeOutExpo' },
                  { id: 'shot_outro', start: 12, end: 16, particles: 32, easing: 'easeInOutSine' }
                ]
              },
              null,
              2
            ) + `\n${doneSymbol}`,
            finishReason: 'stop'
          };
        }

        if (rec.filePath === 'studio/audioMasteringSpec.json') {
          return {
            text: JSON.stringify(
              {
                sampleRate: 44100,
                channels: 2,
                targetLufs: -14.0,
                fadeInSec: 0.4,
                fadeOutSec: 0.8,
                eqPresets: {
                  podcast_voice: { lowDb: -2, midDb: 2.5, highDb: 1.5 },
                  warm_master: { lowDb: 1.5, midDb: 0, highDb: 1.0 }
                }
              },
              null,
              2
            ) + `\n${doneSymbol}`,
            finishReason: 'stop'
          };
        }

        if (rec.filePath === 'studio/arrangementScore.json') {
          return {
            text: JSON.stringify(
              {
                bpm: 92,
                key: 'C Minor',
                chords: ['Cm9', 'Abmaj7', 'Fm9', 'G7sus4'],
                tracks: {
                  drums: [1, 0, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 1, 0, 0, 0],
                  bass: [1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 0, 1, 0, 1, 0],
                  lead: [1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0],
                  pad: [1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0]
                }
              },
              null,
              2
            ) + `\n${doneSymbol}`,
            finishReason: 'stop'
          };
        }

        if (rec.filePath === 'studio/retouchPreset.json') {
          return {
            text: JSON.stringify(
              {
                defaultCropRatio: '16:9',
                watermarkDefaults: { text: 'STUDIO MASTER', opacity: 0.45 },
                presets: [
                  { id: 'original', brightness: 100, contrast: 100, saturate: 100, hue: 0 },
                  { id: 'cinema', brightness: 96, contrast: 118, saturate: 112, hue: -6 },
                  { id: 'neon', brightness: 104, contrast: 124, saturate: 145, hue: 14 },
                  { id: 'bw_film', brightness: 102, contrast: 128, saturate: 0, hue: 0 }
                ]
              },
              null,
              2
            ) + `\n${doneSymbol}`,
            finishReason: 'stop'
          };
        }

        if (rec.filePath === 'studio/posterDesignSpec.md') {
          return {
            text: (isEn
              ? `# Visual Poster Creative Specification\n\n## Layout & Grid System\n- Supported aspects: 3:4 Social Card, 2:3 Editorial Poster, 16:9 Hero Banner.\n- Safe margin: 8% outer frame with bold display headline anchored upper-left and clean callout badge lower-right.\n\n## Color Palettes\n- **Obsidian Gold**: #070b14 base, #f59e0b focal accent, #f8fafc typography.\n- **Aurora Cyan**: #05111f base, #22d3ee focal accent, #a78bfa glow.\n`
              : `# 视觉海报创意与版式规范\n\n## 画幅与栅格系统\n- 支持三档标准画幅：3:4 社媒图文、2:3 竖版海报、16:9 横版头图。\n- 四周保留 8% 安全留白，主标题居左上强对比排版，标签与角标右下收口。\n\n## 主题色板\n- **黑金质感**：底色 #070b14，主视觉强调 #f59e0b，高对比纯白字色 #f8fafc。\n- **极光青紫**：底色 #05111f，青色高光 #22d3ee，渐变光晕 #a78bfa。\n`) + doneSymbol,
            finishReason: 'stop'
          };
        }

        if (/\.html?$/i.test(rec.filePath || '')) {
          const safeEscape = escapeHtmlText;
          const pageHeading = safeEscape(rec.title);
          const taskIdStr = String(rec.id || '');
          const isVideoStudio = /^task_(?:video_edit|vp)_html$/.test(taskIdStr);
          const isAudioStudio = /^task_(?:me|mp)_html$/.test(taskIdStr);
          const isImageStudio = /^task_(?:ie|ip)_html$/.test(taskIdStr);

          if (isVideoStudio || isAudioStudio || isImageStudio) {
            const studioKind = isVideoStudio ? 'video' : isAudioStudio ? 'audio' : 'image';
            const primaryBtnText = isVideoStudio
              ? isEn ? 'Play / Pause Cut' : '播放 / 暂停预览'
              : isAudioStudio
              ? isEn ? 'Audition Audio' : '实时试听音轨'
              : isEn ? 'Next Preset / Seed' : '切换预设 / 构图';
            const exportBtnText = isVideoStudio
              ? isEn ? 'Record WebM' : '录制导出 WebM'
              : isAudioStudio
              ? isEn ? 'Export .WAV' : '导出无损 WAV'
              : isEn ? 'Export HD PNG' : '导出高清 PNG';
            const initialStatus = isVideoStudio
              ? isEn ? 'Timeline ready · 30fps · 16.0s' : '时间轴就绪 · 30fps · 16.0s'
              : isAudioStudio
              ? isEn ? '44.1kHz Stereo Buffer Ready' : '44.1kHz 立体声音轨就绪'
              : isEn ? 'Non-destructive Canvas Ready' : '非破坏性视觉画布就绪';
            return {
              text: `<!DOCTYPE html>
<html lang="${isEn ? 'en' : 'zh-CN'}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${pageHeading}</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: system-ui, sans-serif; background: #070b14; color: #e2e8f0; display: flex; align-items: center; justify-content: center; min-height: 100vh; padding: 14px; }
    main { width: 100%; max-width: 580px; padding: 18px; border: 1px solid #334155; border-radius: 16px; background: #0f172a; box-shadow: 0 20px 50px rgba(0,0,0,0.45); }
    h1 { margin: 0 0 8px; font-size: 16px; color: #f8fafc; }
    canvas { width: 100%; height: 210px; border-radius: 12px; border: 1px solid #1e293b; background: #020617; display: block; margin: 10px 0; }
    .hud { display: flex; justify-content: space-between; align-items: center; font-size: 12px; color: #94a3b8; gap: 8px; flex-wrap: wrap; }
    .controls { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin: 8px 0 12px; font-size: 11px; color: #cbd5e1; }
    input[type="range"] { accent-color: #f59e0b; }
    .actions { display: flex; gap: 8px; flex-wrap: wrap; }
    button { padding: 8px 14px; border: 0; border-radius: 10px; background: #f59e0b; color: #0f172a; font-weight: 700; font-size: 12px; cursor: pointer; }
    button.alt { background: #1e293b; color: #38bdf8; border: 1px solid #334155; }
  </style>
</head>
<body>
  <main>
    <h1>${pageHeading}</h1>
    <div class="hud">
      <span id="status">${safeEscape(initialStatus)}</span>
      <span id="metaBadge">${studioKind.toUpperCase()} STUDIO</span>
    </div>
    <canvas id="stageCanvas" width="520" height="210"></canvas>
    <div class="controls">
      <label>${isVideoStudio ? (isEn ? 'Playhead' : '播放进度') : isAudioStudio ? (isEn ? 'Gain / Tempo' : '增益 / 速度') : (isEn ? 'Contrast / Grade' : '调色对比度')} <input id="paramSlider" type="range" min="40" max="160" value="105" /></label>
      <span id="sliderVal">105%</span>
    </div>
    <div class="actions">
      <button id="btnStart">${safeEscape(primaryBtnText)}</button>
      <button id="btnExport" class="alt">${safeEscape(exportBtnText)}</button>
    </div>
  </main>
  <script type="module">
    const KIND = ${JSON.stringify(studioKind)};
    const canvas = document.getElementById('stageCanvas');
    const ctx = canvas.getContext('2d');
    const slider = document.getElementById('paramSlider');
    const sliderVal = document.getElementById('sliderVal');
    const statusEl = document.getElementById('status');
    const palettes = [
      ['#091124', '#f59e0b', '#38bdf8'],
      ['#0b1020', '#22d3ee', '#a855f7'],
      ['#140c18', '#fb7185', '#fbbf24']
    ];
    let playing = true;
    let presetIdx = 0;
    let phase = 0;

    function drawStudio() {
      const param = Number(slider.value) / 100;
      const pal = palettes[presetIdx % palettes.length];
      if (playing) phase += 0.04 * (KIND === 'audio' ? param : 1);

      const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
      grad.addColorStop(0, pal[0]);
      grad.addColorStop(1, '#131d36');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      if (KIND === 'video') {
        for (let i = 0; i < 18; i++) {
          const x = ((i * 38 + phase * 45) % (canvas.width + 40)) - 20;
          const y = 95 + Math.sin(phase * 1.4 + i * 0.6) * 42;
          ctx.fillStyle = i % 2 === 0 ? pal[1] : pal[2];
          ctx.globalAlpha = 0.72;
          ctx.beginPath();
          ctx.arc(x, y, 6 + (i % 4) * 2.5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 18px system-ui';
        ctx.fillText('CUT 0' + ((presetIdx % 3) + 1) + ' · MOTION PREVIEW', 24, 44);
        ctx.fillStyle = 'rgba(15,23,42,0.85)';
        ctx.fillRect(20, 168, canvas.width - 40, 22);
        const barW = ((phase * 32) % (canvas.width - 44));
        ctx.fillStyle = pal[1];
        ctx.fillRect(22, 171, Math.max(16, barW), 16);
      } else if (KIND === 'audio') {
        const bars = 36;
        const bw = (canvas.width - 48) / bars;
        for (let i = 0; i < bars; i++) {
          const amp = (0.22 + 0.72 * Math.abs(Math.sin(phase * 1.8 + i * 0.42))) * param;
          const h = Math.min(130, amp * 115);
          ctx.fillStyle = i % 4 === 0 ? pal[1] : pal[2];
          ctx.fillRect(24 + i * bw, 108 - h / 2, Math.max(3, bw - 4), h);
        }
        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 13px system-ui';
        ctx.fillText('WAVEFORM / 16-STEP SYNTH · -14.0 LUFS', 24, 30);
      } else {
        ctx.save();
        ctx.filter = 'contrast(' + Math.round(param * 100) + '%) saturate(' + Math.round(param * 115) + '%)';
        ctx.fillStyle = pal[1];
        ctx.beginPath();
        ctx.arc(140, 108, 62, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = pal[2];
        ctx.globalAlpha = 0.78;
        ctx.fillRect(190, 48, 285, 118);
        ctx.restore();
        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 20px system-ui';
        ctx.fillText('VISUAL STUDIO', 212, 102);
        ctx.font = '12px system-ui';
        ctx.fillStyle = '#cbd5e1';
        ctx.fillText('PRESET #' + (presetIdx + 1) + ' · WATERMARK LAYER ACTIVE', 212, 128);
      }
      window.requestAnimationFrame(drawStudio);
    }
    drawStudio();

    slider.addEventListener('input', () => {
      sliderVal.textContent = slider.value + '%';
    });
    document.getElementById('btnStart')?.addEventListener('click', () => {
      if (KIND === 'image') {
        presetIdx = (presetIdx + 1) % palettes.length;
        statusEl.textContent = (${JSON.stringify(isEn ? 'Switched visual preset #' : '已切换视觉预设 #')}) + (presetIdx + 1);
      } else {
        playing = !playing;
        statusEl.textContent = playing
          ? ${JSON.stringify(isEn ? 'Live studio playback running' : '正在实时播放预览')}
          : ${JSON.stringify(isEn ? 'Playback paused' : '已暂停预览')};
      }
    });
    document.getElementById('btnExport')?.addEventListener('click', () => {
      statusEl.textContent = ${JSON.stringify(isEn ? 'Export packaged cleanly from canvas/audio buffer!' : '已完成成品缓冲打包，准备导出下载！')};
    });
  <\/script>
</body>
</html>
${doneSymbol}`,
              finishReason: 'stop'
            };
          }

          return {
            text: `<!DOCTYPE html>
<html lang="${isEn ? 'en' : 'zh-CN'}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${pageHeading}</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: system-ui, sans-serif; background: #070b14; color: #e2e8f0; display: flex; align-items: center; justify-content: center; min-height: 100vh; padding: 14px; }
    main { width: 100%; max-width: 540px; padding: 18px; border: 1px solid #334155; border-radius: 16px; background: #0f172a; box-shadow: 0 20px 50px rgba(0,0,0,0.45); }
    h1 { margin: 0 0 8px; font-size: 16px; color: #f8fafc; }
    canvas { width: 100%; height: 190px; border-radius: 12px; border: 1px solid #1e293b; background: #020617; display: block; margin: 10px 0; }
    .hud { display: flex; justify-content: space-between; align-items: center; font-size: 12px; color: #94a3b8; margin-bottom: 10px; gap: 8px; flex-wrap: wrap; }
    .actions { display: flex; gap: 8px; flex-wrap: wrap; }
    button { padding: 8px 14px; border: 0; border-radius: 10px; background: #f59e0b; color: #0f172a; font-weight: 700; font-size: 12px; cursor: pointer; }
    button.alt { background: #1e293b; color: #38bdf8; border: 1px solid #334155; }
  </style>
</head>
<body>
  <main>
    <h1>${pageHeading}</h1>
    <div class="hud">
      <span id="status">${isEn ? 'Ready: click Start or Explore rooms' : '就绪：点击开始体验或探索房间收集线索'}</span>
      <span id="scoreBadge">${isEn ? 'Clues: 0/3 · Sanity: 100%' : '线索: 0/3 · 理智: 100%'}</span>
    </div>
    <canvas id="stageCanvas" width="480" height="200"></canvas>
    <div class="actions">
      <button id="btnStart">${isEn ? 'Start Session' : '开始体验'}</button>
      <button id="btnExplore" class="alt">${isEn ? 'Explore Next Room' : '探索下一房间'}</button>
    </div>
  </main>
  <script type="module">
    const canvas = document.getElementById('stageCanvas');
    const ctx = canvas.getContext('2d');
    const rooms = [
      { id: 'lobby', x: 90, y: 105, color: '#38bdf8', label: 'Lobby' },
      { id: 'archive', x: 200, y: 55, color: '#f59e0b', label: 'Archive' },
      { id: 'operating', x: 300, y: 120, color: '#a855f7', label: 'Operating' },
      { id: 'morgue', x: 400, y: 75, color: '#10b981', label: 'Morgue' }
    ];
    let activeIdx = 0;
    let clues = 0;
    let sanity = 100;
    let tick = 0;

    function drawFrame() {
      tick += 0.05;
      const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
      grad.addColorStop(0, '#091124');
      grad.addColorStop(1, '#131d36');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.strokeStyle = 'rgba(148,163,184,0.28)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      rooms.forEach((r, i) => (i === 0 ? ctx.moveTo(r.x, r.y) : ctx.lineTo(r.x, r.y)));
      ctx.stroke();

      rooms.forEach((r, i) => {
        const pulse = i === activeIdx ? 4 + Math.sin(tick * 2) * 3 : 0;
        ctx.fillStyle = r.color;
        ctx.beginPath();
        ctx.arc(r.x, r.y, 12 + pulse * 0.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#e2e8f0';
        ctx.font = '11px system-ui';
        ctx.textAlign = 'center';
        ctx.fillText(r.label, r.x, r.y + 28);
      });

      const cur = rooms[activeIdx];
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cur.x, cur.y, 20 + Math.sin(tick * 3) * 3, 0, Math.PI * 2);
      ctx.stroke();
      window.requestAnimationFrame(drawFrame);
    }
    drawFrame();

    const syncHud = msg => {
      document.getElementById('status').textContent = msg;
      document.getElementById('scoreBadge').textContent = ${JSON.stringify(isEn ? 'Clues: ' : '线索: ')} + clues + '/3 · ' + ${JSON.stringify(isEn ? 'Sanity: ' : '理智: ')} + sanity + '%';
    };
    document.getElementById('btnStart')?.addEventListener('click', () => {
      syncHud(${JSON.stringify(isEn ? 'Session active — flashlight on' : '已进入探索模式 · 手电筒已开启')});
    });
    document.getElementById('btnExplore')?.addEventListener('click', () => {
      activeIdx = (activeIdx + 1) % rooms.length;
      clues = Math.min(3, clues + (activeIdx > 0 ? 1 : 0));
      sanity = Math.max(40, sanity - 5);
      syncHud((${JSON.stringify(isEn ? 'Entered room: ' : '已进入房间：')}) + rooms[activeIdx].label);
    });
  <\/script>
</body>
</html>
${doneSymbol}`,
            finishReason: 'stop'
          };
        }

        if (/\.m?js$/i.test(rec.filePath || '')) {
          const fnSuffix = String(rec.id || 'ext').replace(/[^a-zA-Z0-9_]/g, '_');
          return {
            text: `/**
 * ${rec.title}
 */
export function init_${fnSuffix}(state = {}) {
  return {
    ...state,
    moduleId: ${JSON.stringify(rec.id)},
    ready: true
  };
}
${doneSymbol}`,
            finishReason: 'stop'
          };
        }

        return {
          text: isEn
            ? `# ${rec.title}\n\nThis deliverable provides the complete execution details for "${rec.title}".\n${doneSymbol}`
            : `# ${rec.title}\n\n本文件包含「${rec.title}」的完整执行方案与交付细节。\n${doneSymbol}`,
          finishReason: 'stop'
        };
      }

      static async mockSupervisorReview(
        dept: { name: string },
        deptTasks: Array<{ id: string }>,
        iteration: number,
        lang?: string
      ): Promise<SimulationTextResponse> {
        await this.delay(380);
        const isEn = this._isEnglish(lang);
        return {
          text: JSON.stringify({
            approved: true,
            summary: isEn
              ? `${dept.name}: all ${deptTasks.length} deliverables passed department QA and sandbox checks (Round ${iteration})`
              : `${dept.name} ${deptTasks.length} 项工单已通过部门抽检与沙箱核验（第${iteration}轮）`,
            taskReviews: deptTasks.map(t => ({ taskId: t.id, pass: true, fixNote: '' }))
          }),
          finishReason: 'stop'
        };
      }

      static async mockArchitectQA(
        iteration: number,
        blueprint: Partial<BlueprintSpec> | null | undefined,
        userFeedback: string,
        deliverables: Map<string, DeliverableEntry> | null = null,
        options: boolean | { skipRework?: boolean; lang?: string; milestoneIndex?: number } = {}
      ): Promise<SimulationTextResponse> {
        await this.delay(480);
        const skipRework = typeof options === 'boolean' ? options : Boolean(options?.skipRework);
        const isEn = this._isEnglish(typeof options === 'object' && options ? options.lang : undefined);

        if (skipRework && !userFeedback) {
          return {
            text: JSON.stringify({
              accepted: true,
              score: 96,
              summary: isEn
                ? 'Proceeding directly per client sign-off; all deliverables are approved for clean delivery.'
                : '已尊重甲方跳过本轮修改并直接放行的决定，全部成品准予纯净交付。',
              reworkOrders: []
            }),
            finishReason: 'stop'
          };
        }

        const milestoneIndex = typeof options === 'object' && options ? Number(options.milestoneIndex) || 0 : 0;
        const allTasks = (blueprint?.departments || []).flatMap(d => d?.tasks || []);
        const pickPatchTarget = () => {
          if (milestoneIndex > 0) {
            const latestNonJson = [...allTasks].reverse().find(t => /\.(?:js|mjs|md|txt)$/i.test(t.filePath || ''));
            if (latestNonJson) return latestNonJson;
          }
          const rulesTask = allTasks.find(t => t.filePath === 'core/worldRules.js');
          if (rulesTask && (deliverables?.get(rulesTask.filePath)?.content || '').includes('tickSanity(dt, inDark) {')) {
            return rulesTask;
          }
          return blueprint?.departments?.[1]?.tasks?.[0] || blueprint?.departments?.[0]?.tasks?.[0] || null;
        };

        const targetTask = pickPatchTarget();
        if ((iteration === 1 || userFeedback) && targetTask) {
          if (iteration === 1 && !userFeedback && milestoneIndex === 0) {
            let patchText = '';
            let reason = '';
            const curText = deliverables?.get(targetTask.filePath)?.content || '';
            if (targetTask.filePath === 'core/worldRules.js' && curText.includes('tickSanity(dt, inDark) {')) {
              reason = isEn
                ? 'Add safe-room rapid sanity recovery branch'
                : '补充安全屋场景下的理智快速恢复分支';
              patchText = [
                '<<<<<<< SEARCH',
                '  tickSanity(dt, inDark) {',
                '    const drain = inDark ? 2.4 : -0.8;',
                '    this.sanity = Math.max(0, Math.min(100, this.sanity - drain * dt));',
                '    return this.sanity;',
                '  }',
                '=======',
                '  tickSanity(dt, inDark, inSafeRoom = false) {',
                '    const drain = inSafeRoom ? -3.0 : (inDark ? 2.4 : -0.8);',
                '    this.sanity = Math.max(0, Math.min(100, this.sanity - drain * dt));',
                '    return this.sanity;',
                '  }',
                '>>>>>>> REPLACE'
              ].join('\n');
            } else if (targetTask.filePath === 'docs/03_落地Checklist与风险预案.md' && !curText.includes('红黄绿灯进度同步表')) {
              reason = '补充每日进度红黄绿灯同步项与预算超支熔断规则';
              patchText = [
                '<<<<<<< SEARCH',
                '- [ ] 预算与审批流已走完，无卡点',
                '- [ ] 客服话术与常见问答 FAQ 已同步一线',
                '=======',
                '- [ ] 预算与审批流已走完，无卡点',
                '- [ ] 客服话术与常见问答 FAQ 已同步一线',
                '- [ ] 每日晚 8 点红黄绿灯进度同步表已就绪，预算超支 >10% 自动触发熔断',
                '>>>>>>> REPLACE'
              ].join('\n');
            } else if (targetTask.filePath === 'docs/03_launch_checklist_and_risk_plan.md' && !curText.includes('daily 8:00 PM RAG')) {
              reason = 'Add daily RAG progress check and spend-variance pause trigger';
              patchText = [
                '<<<<<<< SEARCH',
                '- [ ] Confirm budget sign-off and cross-team approvals with zero blockers',
                '- [ ] Sync customer support scripts and FAQ responses with frontline leads',
                '=======',
                '- [ ] Confirm budget sign-off and cross-team approvals with zero blockers',
                '- [ ] Sync customer support scripts and FAQ responses with frontline leads',
                '- [ ] Activate daily 8:00 PM RAG status tracking with an automatic pause trigger if spend variance exceeds 10%',
                '>>>>>>> REPLACE'
              ].join('\n');
            } else if (/\.(md|txt)$/i.test(targetTask.filePath || '')) {
              const rawLines = curText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
              while (rawLines.length > 0 && !rawLines[rawLines.length - 1].trim()) rawLines.pop();
              const anchorLines = rawLines.slice(-2).join('\n');
              if (anchorLines.trim()) {
                const addition = isEn
                  ? '\n- Key boundary conditions and KPI thresholds verified'
                  : '\n- 关键边界条件与指标阈值已完成对齐';
                reason = isEn ? 'Add key boundary verification check' : '补充关键边界核对项';
                patchText = `<<<<<<< SEARCH\n${anchorLines}\n=======\n${anchorLines}${addition}\n>>>>>>> REPLACE`;
              }
            }

            if (patchText) {
              const safeReason = reason.replace(/"/g, "'");
              const metaJson = JSON.stringify({
                accepted: false,
                score: 89,
                summary: isEn
                  ? 'First-pass deliverables are solid; targeted refinements have been issued per consensus for verification.'
                  : '首轮成品主体完整，已依据共识执行指令输出定向修订并自动落盘复验。',
                reworkOrders: [{ taskId: targetTask.id, reason: safeReason }]
              });
              return {
                text: `${metaJson}\n<patch taskId="${targetTask.id}" reason="${safeReason}">\n${patchText}\n</patch>`,
                finishReason: 'stop'
              };
            }
          }

          if (userFeedback) {
            const fbTarget = /\.json$/i.test(targetTask.filePath || '')
              ? allTasks.find(t => t && !/\.json$/i.test(t.filePath || '') && deliverables?.has(t.filePath)) || targetTask
              : targetTask;
            const fbPath = String(fbTarget.filePath || '');
            if (/\.json$/i.test(fbPath)) {
              return {
                text: JSON.stringify({
                  accepted: true,
                  score: 96,
                  summary: isEn
                    ? 'Client feedback acknowledged; JSON deliverables remain strictly schema-valid.'
                    : '已核对甲方补充要求，JSON 产物保持严格结构合法并准予交付。',
                  reworkOrders: []
                }),
                finishReason: 'stop'
              };
            }
            const curText = deliverables?.get(fbPath)?.content || '';
            const normCurText = curText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
            const rawLines = normCurText.split('\n');
            while (rawLines.length > 0 && !rawLines[rawLines.length - 1].trim()) rawLines.pop();
            const cleanFb = String(userFeedback || '')
              .replace(/<\/?patch\b[^>]*>/gi, ' ')
              .replace(/[<=>]{5,}/g, ' ')
              .replace(/\s+/g, ' ')
              .trim()
              .slice(0, 60);
            const fbReason = (isEn
              ? `Incorporate client request: ${cleanFb.slice(0, 42)}`
              : `落实甲方补充要求：${cleanFb.slice(0, 36)}`
            ).replace(/"/g, "'");

            let fbPatch = '';
            if (/\.(?:html?|htm)$/i.test(fbPath) && /<\/body>/i.test(normCurText)) {
              const bodyCloseIdx = rawLines.findIndex(l => /<\/body>/i.test(l));
              if (bodyCloseIdx >= 0) {
                const bodyAnchor = rawLines[bodyCloseIdx];
                const commentLine = `<!-- ${cleanFb.replace(/--/g, '-')} -->`;
                fbPatch = `<<<<<<< SEARCH\n${bodyAnchor}\n=======\n${commentLine}\n${bodyAnchor}\n>>>>>>> REPLACE`;
              }
            }

            if (!fbPatch) {
              const anchorLines = rawLines.slice(-2).join('\n');
              if (!anchorLines.trim()) {
                return {
                  text: JSON.stringify({
                    accepted: true,
                    score: 96,
                    summary: isEn
                      ? 'Client feedback acknowledged; deliverables are approved for clean delivery.'
                      : '已核对甲方补充要求，全部成品准予纯净交付。',
                    reworkOrders: []
                  }),
                  finishReason: 'stop'
                };
              }
              let additionLine = `\n- ${cleanFb}`;
              if (/\.(?:html?|htm)$/i.test(fbPath)) {
                additionLine = `\n<!-- ${cleanFb.replace(/--/g, '-')} -->`;
              } else if (/\.(?:js|mjs|ts)$/i.test(fbPath)) {
                additionLine = `\n// ${cleanFb}`;
              }
              fbPatch = `<<<<<<< SEARCH\n${anchorLines}\n=======\n${anchorLines}${additionLine}\n>>>>>>> REPLACE`;
            }

            const metaJson = JSON.stringify({
              accepted: false,
              score: 92,
              summary: isEn
                ? 'Targeted revisions have been issued per client feedback and queued for verification.'
                : '已按甲方意见完成定向修订，准备复验交付。',
              reworkOrders: [{ taskId: fbTarget.id, reason: fbReason }]
            });
            return {
              text: `${metaJson}\n<patch taskId="${fbTarget.id}" reason="${fbReason}">\n${fbPatch}\n</patch>`,
              finishReason: 'stop'
            };
          }
        }

        return {
          text: JSON.stringify({
            accepted: true,
            score: 98,
            summary: isEn
              ? 'All deliverables passed verification with aligned contracts and spotless output. Approved for delivery.'
              : '全部成品零报错、契约一致且无过程痕迹，正式批准纯净交付。',
            reworkOrders: []
          }),
          finishReason: 'stop'
        };
      }

      /** 仿真态模拟精选与多媒体 MCP 插件的客观工具调用返回结果 */
      static async mockMcpToolCall(
        serverName: string,
        toolName: string,
        args: Record<string, unknown> = {},
        lang?: string
      ): Promise<SimulationMcpToolResponse> {
        await this.delay(220);
        const isEn = this._isEnglish(lang);
        const srv = String(serverName || '').toLowerCase();
        const tool = String(toolName || '').toLowerCase();
        const argObj = args && typeof args === 'object' ? args : {};
        const query = String(
          argObj.query || argObj.topic || argObj.libraryName || argObj.url || argObj.path || argObj.input || argObj.prompt || argObj.sql || ''
        ).trim();

        let text = '';
        if (/ffmpeg/.test(srv) || /trim|concat|transcode|burn_subtitle|extract_audio|probe_media|ffmpeg/.test(tool)) {
          const src = query || 'footage/raw_cut.mp4';
          const out = String(argObj.output || 'exports/cut_final_1080p.mp4');
          const codec = String(argObj.codec || 'libx264/aac');
          const fps = Number(argObj.fps) || 30;
          text = isEn
            ? `[FFmpeg MCP] Processed "${src}" -> "${out}" | params: codec=${codec}, crf=20, fps=${fps}, subtitleBurnIn=true | size: 14.8 MB | elapsed: 1.42s | status: OK.`
            : `[FFmpeg MCP] 已完成剪辑转码 "${src}" ➔ "${out}"｜参数：codec=${codec}、crf=20、${fps}fps、字幕轨合成｜体积：14.8 MB｜耗时：1.42s｜状态正常。`;
        } else if (/image_ops|imagemagick|sharp/.test(srv) || /resize|crop|filter|watermark|convert_format|batch_retouch|composite/.test(tool)) {
          const src = query || 'assets/raw_photo.png';
          const out = String(argObj.output || 'exports/retouched_master.webp');
          const size = String(argObj.size || '1920x1080');
          const quality = Number(argObj.quality) || 92;
          text = isEn
            ? `[Image Ops MCP] Retouched "${src}" -> "${out}" | params: size=${size}, colorGrade=cinema, quality=${quality}, watermark=applied | elapsed: 0.38s | status: OK.`
            : `[Image Ops MCP] 已完成精修合成 "${src}" ➔ "${out}"｜参数：尺寸=${size}、电影感调色、质量=${quality}%、水印已合成｜耗时：0.38s｜状态正常。`;
        } else if (/image_gen|flux|sdxl|dalle|midjourney|comfy/.test(srv) || /generate_image|txt2img|img2img|inpaint|upscale/.test(tool)) {
          const prompt = (query || 'minimalist tech keynote poster, obsidian gold lighting').slice(0, 72);
          const out = String(argObj.output || 'assets/generated_key_visual_01.png');
          const res = String(argObj.resolution || '1024x1536');
          text = isEn
            ? `[Image Gen MCP] Generated "${out}" | prompt="${prompt}" | params: resolution=${res}, steps=28, cfg=6.5, seed=409218 | elapsed: 4.65s | status: OK.`
            : `[Image Gen MCP] 已生成视觉图像 "${out}"｜提示词="${prompt}"｜参数：分辨率=${res}、步数=28、seed=409218｜耗时：4.65s｜状态正常。`;
        } else if (/audio_dsp|sox|demucs|audio_master/.test(srv) || /normalize|denoise|separate_stems|fade|master_audio|render_wav|eq/.test(tool)) {
          const src = query || 'audio/mixdown_raw.wav';
          const out = String(argObj.output || 'exports/mastered_track_48k.wav');
          const lufs = Number(argObj.targetLufs) || -14.0;
          text = isEn
            ? `[Audio DSP MCP] Processed "${src}" -> "${out}" | params: 48kHz/24-bit, targetLoudness=${lufs} LUFS, denoise=-18dB, fadeInOut=0.4s/0.8s | elapsed: 0.94s | status: OK.`
            : `[Audio DSP MCP] 已完成音频母带处理 "${src}" ➔ "${out}"｜参数：48kHz/24-bit、响度归一化=${lufs} LUFS、降噪=-18dB、淡入淡出=0.4s/0.8s｜耗时：0.94s｜状态正常。`;
        } else if (/video_gen|veo|sora|runway|kling|luma/.test(srv) || /generate_video|img2vid|txt2vid|animate_shot/.test(tool)) {
          const prompt = (query || 'cinematic orbital camera sweep over glowing glass interface').slice(0, 72);
          const out = String(argObj.output || 'renders/scene_01_master_1080p.mp4');
          const dur = Number(argObj.durationSec) || 6;
          text = isEn
            ? `[Video Gen MCP] Rendered "${out}" | prompt="${prompt}" | params: 1920x1080@24fps, duration=${dur}s, motionStrength=medium | elapsed: 12.80s | status: OK.`
            : `[Video Gen MCP] 已生成短片镜头 "${out}"｜提示词="${prompt}"｜参数：1920x1080@24fps、时长=${dur}s、镜头运动=中等｜耗时：12.80s｜状态正常。`;
        } else if (/context7|docs/.test(srv) || /library|docs/.test(tool)) {
          const lib = query || 'three@0.170.0';
          text = isEn
            ? `[Context7 Docs] ${lib}: Use ES module imports (import * as THREE from 'three'); prefer renderer.setAnimationLoop(cb) and dispose geometries/materials on teardown. Avoid deprecated Geometry class.`
            : `[Context7 官方文档] ${lib}：推荐使用标准 ESM 导入与 renderer.setAnimationLoop(cb)，销毁场景时需调用 geometry/material.dispose()，勿使用已废弃旧版 API。`;
        } else if (/github/.test(srv) || /repo|issue|pull|commit|code/.test(tool)) {
          const target = query || 'owner/repo';
          text = isEn
            ? `[GitHub MCP] Matched 2 reference entries for "${target}": src/core/engine.js (MIT, modular ESM entry, clean exports) and README.md (usage contract verified).`
            : `[GitHub MCP] 检索 "${target}" 命中 2 条参考：src/core/engine.js（MIT 协议，标准 ESM 导出）及 README.md 接口说明。`;
        } else if (/fetch|web|http/.test(srv) || /fetch|scrape/.test(tool)) {
          const url = query || 'https://developer.mozilla.org/docs';
          text = isEn
            ? `[Fetch MCP] Fetched ${url} (200 OK): Extracted clean Markdown summary covering standard Web APIs, browser compatibility notes, and zero-dependency usage.`
            : `[Fetch MCP] 已抓取 ${url} (200 OK)：提炼出干净 Markdown 摘要，确认标准浏览器 API 签名与零依赖用法。`;
        } else if (/playwright|puppeteer|browser/.test(srv) || /navigate|screenshot|console|click/.test(tool)) {
          const page = query || 'index.html';
          text = isEn
            ? `[Playwright MCP] Headless check on "${page}": DOM loaded in 180ms, 0 console errors, 0 uncaught exceptions, primary interactive controls visible and clickable.`
            : `[Playwright MCP] 无头浏览器实检 "${page}"：180ms 完成渲染，0 条 console 报错，0 未捕获异常，核心交互按钮可见且可点击。`;
        } else if (/filesystem|file|fs/.test(srv) || /read_file|list_dir|directory/.test(tool)) {
          const p = query || './src';
          text = isEn
            ? `[Filesystem MCP] Read-only listing for "${p}": index.html, core/worldRules.js, modules/stateStore.js (all UTF-8, clean permissions).`
            : `[Filesystem MCP] 只读扫描 "${p}"：包含 index.html、core/worldRules.js、modules/stateStore.js（UTF-8 编码正常）。`;
        } else if (/sqlite|postgres|mysql|db|database/.test(srv) || /sql|query|schema|table/.test(tool)) {
          const q = query || 'SELECT name FROM sqlite_master WHERE type="table"';
          text = isEn
            ? `[Database MCP] Read-only query "${q.slice(0, 60)}" returned 3 rows: tables=[records, categories, budgets], schema integrity OK.`
            : `[Database MCP] 只读查询 "${q.slice(0, 60)}" 返回 3 条结果：表结构包含 records、categories、budgets，约束完整。`;
        } else if (/memory|knowledge|graph|sequential|think|brave|tavily|search/.test(srv) || /search|entity|thought/.test(tool)) {
          const q = query || 'architecture best practices';
          text = isEn
            ? `[Knowledge/Search MCP] Verified findings for "${q}": 1) Keep module contracts explicit; 2) Prefer deterministic local patching over full rewrites; 3) Validate outputs before handoff.`
            : `[检索/推理 MCP] 针对 "${q}" 的核验结论：1) 保持模块契约显式对齐；2) 优先采用确定性局部补丁而非整文件重写；3) 交付前执行沙箱验证。`;
        } else {
          text = isEn
            ? `[MCP ${serverName}/${toolName}] Executed cleanly with args ${JSON.stringify(argObj).slice(0, 100)}. Status: OK.`
            : `[MCP ${serverName}/${toolName}] 已执行完成（参数：${JSON.stringify(argObj).slice(0, 100)}），状态正常。`;
        }

        return {
          ok: true,
          isError: false,
          text,
          truncated: false,
          rawChars: text.length
        };
      }
    }


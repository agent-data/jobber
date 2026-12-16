---
description: Search for job opportunities, investigate source evidence, assess personal fit, and compare recommendations.
---

# Research and assess opportunities

## Purpose

Find opportunities worth the user's attention and explain why they matter to this person. Search and assessment inform each other. A posting can reveal a useful query, a mistaken assumption, or an important unanswered question about preferences.

Use these methods according to the current task. A new search, a comparison of saved postings, and a question about one role need different amounts of investigation. Keep the work focused on the decision the user is trying to make.

## Translate preferences into search inputs

Use `find_jobs` to discover job postings through agent-data Find. Use the current preferences to choose keywords and supported search criteria.

Keep these three parts separate:

| Part | What belongs here | Example |
| --- | --- | --- |
| `keywords` | Job titles, responsibilities, or technical keywords | `web scraping` |
| Structured criteria | Required `location` and supported workplace, employment, or date criteria | A United States search with `workplaceTypes: ["remote"]` |
| Assessment context | Personal background, motivations, priorities, and conditional trade-offs | Prefer seed-stage companies, but consider other companies with suitable work |

Write `keywords` as words that a person could enter into a job board. Use the words that employers use for the work. Keep conversational instructions and the user's biography in the assessment context.

Choose a coherent search direction for each query. For example, `web scraping`, `crawler engineer`, and `data acquisition engineer` explore related work. They can be separate searches when the results show a useful coverage gap. A query does not need every adjacent title at once.

Distinguish a different search term from a changed preference. A broader title can reveal suitable work without changing the user's desired responsibilities or seniority. A title match alone does not establish personal fit.

Use `learn-preferences` when an unresolved preference would materially change the search. An exploratory search can also supply examples for that conversation. Keep consequential assumptions visible to the user.

## Choose supported search criteria

Supply geography in `location`. Include region or country context when a place name is ambiguous. Location is required; Find does not choose a default country. Remote work does not establish where an employer can hire the user.

If geography is unknown and matters to the search, ask a short question. If an exploratory search is useful first, explain the geographic scope you use. Inspect each returned location before describing the search coverage.

Use `workplaceTypes` for arrangements such as remote, hybrid, or onsite. Use `employmentTypes` for terms such as full_time, part_time, or contract. Each array contains acceptable alternatives. Omission or an empty array leaves that criterion unrestricted. Follow the tool description for date boundaries and source selection.

Keep soft preferences separate from strict criteria. If remote work is optional, a remote-only search can remove acceptable onsite roles. For a targeted remote search, explain that scope. Keep the broader preference available for later searches and assessment.

Keep requirements without a supported field in the assessment context. For example, check a salary requirement against the posting evidence. Preserve currency, pay period, and base-versus-total distinctions. Do not invent request fields to express unsupported criteria.

Source retrieval does not prove that every posting meets every requirement. Inspect `unverifiedFilters` before claiming that a criterion is satisfied. Check unresolved requirements against posting evidence during review. Missing or ambiguous information remains unknown; it is not a known mismatch or a personal-fit score.

## Construct and run a Find request

Read [Find request examples](references/find-examples.md) when constructing a search or changing its criteria. The examples show keywords, structured criteria, optional preferences, and posting-date sorting.

Omit `sources` to search all enabled sources. Use `list_job_sources` when you need explicit handles or known coverage. Use explicit sources when the task calls for particular coverage.

The `find_jobs` tool starts one search, waits for completion, and retains its first full page. Use `review_deep` for a detailed assessment of a posting. Inspect each returned page before deciding the next request. Check the work, geography, available evidence, and gaps that matter to the user.

Use `find_next_page` with a returned page's `document_id` to read another saved page. Native source pagination differs from saved Find pages. This tool reads more records from that search; it does not retrieve another native source page or refresh the source websites. Use `read_saved_evidence` to inspect records that Jobber already received.

Preserve broad discovery while making recommendations selective. Retain access to all postings returned on requested pages, including those not yet assessed. More requested pages and more detailed recommendations are separate choices. Poor results can reflect query wording, source coverage, or unsuitable work. Investigate the relevant cause before concluding that no suitable opportunities exist.

## Continue an interrupted or failed search

An HTTP 5xx response is an execution failure. It is not evidence that the user supplied invalid preferences or that no jobs match. Report the failure in plain language. Retain the error message and request identifier when available. Keep the user's requirements intact.

Use `resume_job_search` with a known search ID after interrupted waiting. Find accepted searches through `job-search` evidence. A failed status read does not establish that the search failed. An expired page does not require a new search unless fresh work serves the user's request.

After an uncertain submission, reuse a supplied idempotency key with identical criteria. Do not assume that the submission failed. Use `cancel_job_search` when the user wants remote work to stop. Stopping local waiting does not cancel that work.

Keep job discovery on Find. If an observed source failure supports a useful alternative request, explain the resulting coverage change. A different query can improve retrieval, but it does not prove that the service recovered. Otherwise, report the blocker and preserve the search context for continuation.

## Read the result before choosing further investigation

Use the available title, employer, location, compensation, employment type, working arrangement, and posting date or text. These fields can support an initial understanding of the opportunity. They do not guarantee that the result includes a complete description or every consequential condition. Inspect `unverifiedFilters` before claiming that a posting satisfies a criterion. Remote work does not establish worldwide eligibility.

Identify the uncertainty that matters for a potentially useful posting. It might concern duties, required experience, office attendance, compensation, or decision authority. Investigate that uncertainty through the available evidence and review capabilities.

Use source references to revisit the same posting reliably. Follow the result's retrieval information when requesting details through the underlying source API. A stored result page returns retained evidence. A fresh source request can supply a new observation, which may differ from the earlier one.

For research beyond job discovery, follow the source policy in the system instructions. An available agent-data API can support a specific research task. Other web research can provide relevant background. Distinguish information about an employer generally from evidence about the particular role or team.

## Choose a review method that answers the current question

The review capabilities are alternatives, not stages that every posting must pass through:

- Quick review can help direct attention when a relevance judgment is useful. It returns relevant or not relevant without reasons.
- Deep review can help examine nuanced fit, conditional trade-offs, or several interacting requirements. It returns written reasons, conflicts, and unknowns.
- Direct details can help answer a specific question or support your own assessment of the posting.

These are reasons to consider each method, not guarantees about its accuracy, speed, or cost. Choose using the task, available evidence, and observed tool behavior. A quick negative judgment is not evidence of a particular mismatch unless the inspected source supports that explanation.

Supply a reviewer with enough relevant context to distinguish fit from superficial similarity. Include the desired work, applicable requirements, important experience, conditional exceptions, and any feedback about this opportunity. Preserve recent corrections and the difference between explicit preferences and tentative interpretations.

The review operation obtains the selected posting details through its execution code. Use the operation's actual result to understand what evidence was available. A partial detail response or retrieval failure may leave the review unable to answer a consequential question.

Remain responsible for the final recommendation. Inspect the evidence when a review conflicts with the user's context or when you need to explain its conclusion. Avoid inventing reasons for a quick judgment or assuming a deep explanation is correct merely because it sounds convincing.

## Assess responsibilities, qualifications, and practical fit

Connect each material judgment to the user's relevant preference or experience and the source evidence. Explain the connection rather than repeating matching keywords. A responsibility can be relevant because it provides the kind of work the user wants to do more often.

Distinguish required qualifications from preferred qualifications when the source makes that distinction. Consider relevant experience beyond identical titles or tools. Explain the basis of a transferable fit without inventing experience or asserting that an employer will accept it.

Read leadership and ownership language in context. Determine which decisions the role controls, what work it performs, and whether it includes formal management duties. General culture language can suggest a question to investigate, but it does not settle those responsibilities.

Compare practical terms using their actual meanings. Keep compensation currency, period, location-specific ranges, and base-versus-total distinctions intact. A range that overlaps the user's target does not promise an offer at the desired amount.

Likewise, distinguish remote work from eligibility to work in a particular place. Consider stated attendance, travel, time-zone, and authorization requirements when they matter to the user. If those terms are absent, explain the relevant uncertainty rather than assuming flexibility or incompatibility.

Keep the overall assessment understandable. An opportunity may deserve investigation because its responsibilities fit while compensation remains unknown. A known conflict with an important requirement may outweigh several attractive features. Describe that reasoning in words rather than inventing a match percentage or a numerical trade-off rule.

## Decide what further work would help

Further investigation is useful when it could change the recommendation or resolve a question the user needs to answer. More retrieval is not automatically more evidence about the decisive issue. A team practice absent from public material may remain a question for an employer conversation.

When a source request fails, preserve the distinction between operational failure and job fit. Use the supported evidence for any partial conclusion it can sustain. Report consequential gaps and consider another useful path without claiming that the missing information establishes rejection.

If findings remain weak, reconsider the search vocabulary, source coverage, and interpretation of the user's request. Explain any proposed change to their requirements before using it. An honest no-fit finding is more useful than recommendations that quietly abandon an important preference.

## Explain recommendations and retain their basis

Choose the opportunities that help the user make the current decision. For each recommendation, make its identity and source easy to find. Explain the most important personal reason to consider it, the material concern, and the useful next question or action.

Use comparable fields when presenting alternatives, while leaving room for differences that matter. Keep a decisive conflict visible beside the opportunity. Offer deeper evidence when useful without reproducing every source field or making the user reconstruct the comparison.

Describe search coverage and unresolved questions accurately. A limited inspected set cannot establish a conclusion about the entire market. Distinguish a newly discovered posting from one the source identifies as newly published.

Preserve the assessment's actual context and evidence references through the available records. When you assess a posting directly, use `record_posting_assessment` with your assessment, relevant user context, and saved evidence references. Delegated reviews retain their own assessment records. Retain earlier assessments when adding a changed conclusion. Use `maintain-search` when feedback, revised preferences, or later observations affect ongoing tracking and reconsideration.

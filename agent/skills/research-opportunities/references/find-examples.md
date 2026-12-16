# Find request examples

These examples show inputs to Jobber's `find_jobs` tool. They are illustrative requests, not captured search results. Replace the example criteria with the user's actual criteria.

## Search for the work itself

A user describes extensive scraping experience, wants scraping to remain central to the job, and specifies a United States search:

```json
{
  "keywords": "web scraping",
  "location": "United States"
}
```

Use related terms such as `crawler engineer` or `data acquisition engineer` when another search can address a useful gap. Keep company stage, motivations, and trade-offs in the context used to assess postings.

Location is required. Ask for the desired geography when it matters. If you make an exploratory search before clarification, explain the geographic scope you use. Omitting `sources` searches all enabled sources. Use `list_job_sources` for explicit handles and coverage.

## Search with a workplace requirement

The user wants remote scraping work and specifies a United States search:

```json
{
  "keywords": "web scraping",
  "location": "United States",
  "workplaceTypes": ["remote"]
}
```

The keywords identify the work. The other criteria express the geography and workplace requirement. Check actual hiring eligibility in the posting. A remote label alone does not establish eligibility. Inspect `unverifiedFilters` for criteria that still need evidence.

If remote work is only a preference, keep acceptable alternatives in scope. You can omit `workplaceTypes` for broader discovery. You can also run a targeted remote search and describe that narrower scope.

## Keep unsupported requirements in assessment context

The user wants full-time security engineering work in London with at least GBP 80,000 in annual base salary:

```json
{
  "keywords": "security engineer",
  "location": "London, United Kingdom",
  "employmentTypes": ["full_time"]
}
```

The typed request has no salary field. Keep the salary requirement in the assessment context and check the returned evidence. Missing salary is unknown. It does not mean that the salary meets or fails the target.

## Sort by posting date

The user wants recent program management postings in Chicago:

```json
{
  "keywords": "program manager",
  "location": "Chicago, Illinois, United States",
  "sort": "newest"
}
```

This sorts observed posting dates in the retrieved set. It does not guarantee complete coverage of new jobs. Omission of `posted` uses the rolling seven-day window. Use `posted: null` or `posted: {}` for unrestricted dates. Follow the tool description for custom date boundaries.

Use the returned `document_id` with `find_next_page` if another saved page would help. Use a new `find_jobs` request when the task requires fresh source data. Use `resume_job_search` with the accepted search ID to continue interrupted waiting.

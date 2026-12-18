---
title: Business automation and API integration
short: Automation & integrations
description: I connect web forms, CRMs and task managers through APIs, with rules for duplicate records, failed steps and requests that need a person to review them.
intro: I connect the tools you already use so the team can spend less time retyping records and more time on decisions.
faq:
  - question: Which task should we automate first?
    answer: Pick a frequent task with clear rules. For a week, record how often it happens, how long it takes and which cases need judgment. That gives us a realistic estimate of the time automation could save.
  - question: When is an existing automation tool enough?
    answer: A ready-made connector can work well for simple rules. I’ll check how it handles partial failures and duplicates, then compare the running cost at your expected volume with the cost of a custom integration.
  - question: What if a tool has no API?
    answer: Scheduled file exports and imports may be an option. We’ll check which methods the vendor supports, how fresh the data needs to be and how to spot a row that failed to import.
---

## Who picks up a request that arrived after hours?

Imagine someone asks for a quote through your website. In the morning a salesperson copies the details into a CRM, assigns a branch and sets a callback reminder. What happens if the customer submits the form again before anyone responds?

I start by tracing one inquiry. We establish how to recognize a returning customer, who owns the follow-up and when a second submission deserves its own record.

## Connecting the systems

In this example, I’d give each submission a stable identifier. If a connection drops and the same request needs another attempt, we can check whether it already arrived. Two separate inquiries from one email address might concern different projects, so I’d keep both for review.

Next we agree on which system owns each piece of information. The form captures the project description. The CRM holds the sales assignment. The task manager shows when the customer expects a call.

## When a connection fails halfway

Suppose the inquiry was saved but the reminder failed. The team should see which step is outstanding and be able to retry that step alone. I also test what happens when no branch matches or the receiving system needs a missing field.

Before switching over, we’ll compare a sample against the manual process. The number of requests, duplicate records and minutes spent on exceptions will help us decide what’s worth automating next.

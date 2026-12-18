---
title: "How to plan your first SaaS product"
description: "Plan a subscription product around two customer accounts. Test onboarding, permissions, billing changes and the reason a customer would return."
service: saas-development
---

A cleaner's weekly rota works well for one company. Another company wants to use it too. You are considering turning that internal scheduling tool into a subscription product.

For a first planning session, I would put two fictional companies on the whiteboard. Give them different working weeks, managers and ideas about who can change a shift. A second customer makes the decisions behind a SaaS product much easier to see.

## Find the repeating task

The manager's goal is to publish a rota the team can rely on every week. A useful first milestone is publishing the first schedule and receiving an acknowledgment from one worker.

Track whether the same manager returns to prepare the second week. If they export the rota and finish every change in a spreadsheet, ask what the spreadsheet still does better.

## Walk through customer boundaries

Create two sample companies and invite a worker who has shifts with both. Decide what the worker sees on sign-in and how they change companies.

- Confirm that each manager can edit only their company's schedule.
- Check that an exported rota contains only that company's workers.
- Remove the worker from one company and confirm they can still access the other.

Include notifications and scheduled reports in those checks. The interface is only one place where company information appears.

## Pick a billing unit customers understand

Imagine a plan priced per active worker. Does someone covering a single shift count? What about a worker who left halfway through a month? Write out an example invoice and ask a manager to predict the total using last month's rota.

If nobody can predict the invoice, a flat fee for a range of team sizes might be easier to explain. Test the wording before building the billing rules.

## Define the exit as well as the entrance

A pilot customer should know how to invite colleagues, get help, export a schedule and end the trial. Decide what remains available after cancellation and explain it clearly.

For an early pilot I would help with the first import manually. Watching someone prepare their second week without assistance will tell you which part of onboarding deserves development time next.

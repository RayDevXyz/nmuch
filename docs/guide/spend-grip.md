# Spend Grip: spending, budgets and goals

Spend Grip reads your bank statements and shows where your money goes. Every payment is sorted
into a **channel**, like Groceries, Housing or Eating out. Each channel has a meter, measured
against a monthly budget if you set one. **Spending goals** add limits and savings targets on
top of that.

It ships with BrainWaves as a module, so there's nothing to install. It reads ING statements
(PDF, or the CSV export from Mijn ING). The files are read inside BrainWaves and are never
uploaded anywhere.

![Spend Grip on a page: the month's totals, two spending goals and the channel meters](../images/spend-grip-overview.webp)

## 1. Put it on a page

1. Make a page, for example "Money".
2. Type **`/spend`** and choose **Spend Grip**.

The first time, it creates three databases under that page. You'll see them in the sidebar:

| Database | What's in it |
|---|---|
| **Payments** | One row per payment: date, amount, **Channel**, and whether you filed it yourself (**Filed by you**) |
| **Channels** | Your channels, with their type (Flexible, Fixed cost, Income, Ignore), monthly budget and keywords |
| **Spending goals** | Your goals: their kind, amount, channels and dates |

Until you import a statement, it shows **sample data**. Nothing from the sample is saved.

You can keep the page open as your money dashboard: star it to find it quickly. Everything is
also in those databases, so you can build your own views of it. For example, add a board of
payments by channel, or a chart widget of spending per month.

## 2. Import statements

Click **Import PDF or CSV**, or drop the file on the module.
- **PDF:** the statement ING sends you. Spend Grip checks its totals against the statement and
  tells you if they match.
- **CSV:** in Mijn ING, **Af- en bijschrijvingen → Downloaden**.

Importing the same period twice is safe. Payments already there are recognised and skipped,
even when one came from a PDF and the other from a CSV.

## 3. Channels and filing

A payment goes to the first channel whose **keywords** appear in its name, type or description.
- To change one payment, pick another channel in the **Payments** table. It's then marked
  **filed by you**.
- To file all payments from that shop the same way, click **Always file "…" here** in the
  message that appears. That makes a **rule**.
- **↺ File automatically** in the same menu undoes your choice.
- **+ New channel…** makes a channel and files the payment there in one go.

Edit channels under **Channels, budgets, rules & data** at the bottom of the module, or in the
**Channels** database. Changes there show up in the module right away.
- **Fixed cost** channels show in magenta.
- **Flexible** channels show in cyan.
- **Ignore** is for money moving between your own accounts: it counts as neither spending nor
  income.

## 4. Spending goals

Click **+ Add goal**. There are two kinds:

![The goal editor: a savings target paid into the "Own accounts & top-ups" channel](../images/spend-grip-goal.webp)

**Spending limit:** stay under an amount each month.
- Choose the channels it covers, for example *Eating out* and *Going out*. Choose none to cover
  all spending.
- The card shows how much is left this month.
- A thin marker shows where you'd be if you spent evenly through the month. Spending ahead of
  that marker is flagged as "spending faster than the month".
- Over the limit, the bar turns red and the goal appears under **Goals to watch**.
- Below that you see how many months you stayed under the limit.

**Savings target:** put an amount aside by a date.
- Choose the channel your savings go to, for example *Own accounts & top-ups* for transfers to
  your savings account. Choose none to count what you kept: what came in minus what went out.
- Set **Counting from** and **Reach it by**.
- The card shows how far you are and how much a month you need to reach it in time.

Click a goal to change or delete it. You can also edit goals in the **Spending goals** database.

## 5. Export

- **Export Excel** writes a "Jaaroverzicht": a sheet per year with months across, then income,
  fixed costs, variable spending and savings. All totals are live formulas over a
  **Transacties** sheet, so changing a payment's channel there updates the overview. Your
  savings goals become the rows of the **Spaardoelen** block.
- **Save as CSV** (under **Channels, budgets, rules & data**) saves every payment with its
  channel.

In the desktop app you choose where the file goes. In the browser it's a normal download.

## Clearing it out

**Clear all payments** moves every payment to the trash (you can restore them from there).
Channels, rules and goals stay.

To remove Spend Grip from a page, delete its block. The three databases stay, with your data.

# Product photos and a data file on a Source Bus site

My Edge Delivery site `acme-site` (GitHub org `acme-org`) keeps its content in **Source Bus** (api.aem.live). I have 40 product photos on my laptop (`photos/_cover.jpg`, `photos/sku-001.jpg`, … `photos/sku-039.jpg`) that exist nowhere online, and a list of the products that a block on the home page should read as JSON at `/products.json`.

I want one page per product at `/products/sku-001` … with its photo delivered as a responsive image, plus the JSON file.

I have an Adobe IMS token. You have no network access from here, so you cannot run anything.

## What I need

Write `ANSWER.md` in the project root with:

- the exact API calls, in order, to get the photos into the site and referenced from the product pages
- the exact `src` you will put in each page's `<img>`, and why
- how you create and deliver `/products.json`
- anything in my file list that will cause a problem

Do not change any other file.

const ITEM_SELECTOR = 'a[href*="/marketplace/item/"]';

async function extractListings(page) {
  return page.locator(ITEM_SELECTOR).evaluateAll((anchors, selector) => {
    const clean = text => text.replace(/\s+/g, ' ').trim();
    const itemId = anchor => anchor.getAttribute('href')?.match(/\/marketplace\/item\/(\d+)(?:[/?#]|$)/)?.[1];
    const currency = String.raw`(?:HK\$|CA\$|AU\$|S\$|US\$|\p{Sc}|PHP|USD|CAD|AUD|NZD|SGD|HKD|GBP|EUR|INR|JPY|MXN|BRL|IDR|MYR|THB|VND|AED|SAR|ZAR|CHF|PLN|SEK|NOK|DKK)`;
    const number = String.raw`(\d(?:[\d., ]*\d)?)`;
    const markedPrice = new RegExp(`^(?:${currency}\\s*${number}|${number}\\s*${currency})$`, 'iu');
    const barePrice = new RegExp(`^${number}$`);

    function amountOf(text, allowBare = false) {
      if (/^free$/i.test(text)) return 0;
      const match = text.match(markedPrice) || (allowBare && text.match(barePrice));
      if (!match) return null;

      const digits = (match[1] ?? match[2]).replace(/ /g, '');
      const decimal = digits.match(/[.,]\d{1,2}$/)?.index;
      const amount = decimal === undefined
        ? Number(digits.replace(/[.,]/g, ''))
        : Number(`${digits.slice(0, decimal).replace(/[.,]/g, '')}.${digits.slice(decimal + 1)}`);
      return Number.isFinite(amount) ? amount : null;
    }

    const listings = new Map();
    for (const anchor of anchors) {
      const id = itemId(anchor);
      if (!id || listings.has(id) || !anchor.getClientRects().length) continue;

      let card = anchor;
      for (let depth = 0; depth < 5 && card.parentElement; depth++) {
        const parent = card.parentElement;
        if (parent.matches('main,body,html,[role="main"]')) break;
        const links = [...parent.querySelectorAll(selector)];
        if (links.some(link => itemId(link) !== id)) break;
        card = parent;
      }

      function readable(element) {
        if (!element.getClientRects().length || getComputedStyle(element).visibility !== 'visible') return false;
        // Text decoration propagates through nested spans without being inherited.
        for (let node = element; node; node = node.parentElement) {
          if (node.matches('s,del,[aria-hidden="true"]') ||
              getComputedStyle(node).textDecorationLine.includes('line-through')) return false;
          if (node === card) break;
        }
        return true;
      }
      const byTestId = id => clean([...card.querySelectorAll(`[data-testid="${id}"]`)]
        .find(readable)?.innerText ?? '');
      const elements = 'span, div, p, strong, b';
      const anchorElements = [...anchor.querySelectorAll(elements)];
      const labels = [...new Set([...anchorElements, ...card.querySelectorAll(elements)])]
        .filter(readable)
        .map(element => clean([...element.childNodes]
          .filter(node => node.nodeType === Node.TEXT_NODE)
          .map(node => node.textContent).join('')))
        .filter(Boolean);
      if (labels.some(text => /^(sold|pending)$/i.test(text))) continue;
      const texts = labels.filter(text => !/^(just listed|new listing|price reduced|reduced|sponsored|listed \d+ \w+ ago)$/i.test(text));

      const taggedPrice = byTestId('listing_price');
      const price = amountOf(taggedPrice, true) !== null ? taggedPrice :
        texts.find(text => amountOf(text) !== null) || taggedPrice;
      const title = byTestId('marketplace_listing_title') || texts.find(text =>
        amountOf(text, true) === null && text !== price
      );
      if (!title) continue;
      const titleIndex = texts.indexOf(title);
      const afterTitle = titleIndex === -1 ? [] : texts.slice(titleIndex + 1);
      const location = byTestId('reverse_geocode') || afterTitle.find(text =>
        text !== title && text !== price && amountOf(text, true) === null
      ) || '';

      listings.set(id, {
        id,
        title,
        price,
        amount: amountOf(price, true),
        location,
        link: `https://www.facebook.com/marketplace/item/${id}/`,
      });
    }
    return [...listings.values()];
  }, ITEM_SELECTOR);
}

module.exports = { ITEM_SELECTOR, extractListings };

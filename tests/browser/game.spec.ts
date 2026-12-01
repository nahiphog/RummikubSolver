import { test, expect } from '@playwright/test';
test('friends create, join, ready, start, draw, and refresh a real table', async ({ browser, page }) => {
  const errors: string[]=[]; page.on('pageerror',e=>errors.push(e.message));
  await page.goto('/'); await expect(page.getByRole('button',{name:'Create a table'})).toBeVisible();
  await page.screenshot({path:'test-results/home-desktop.png',fullPage:true});
  await page.getByLabel('What should we call you?').fill('Alice');
  await page.getByRole('button',{name:'Create a table'}).click();
  await expect(page.getByText('Your table is ready.')).toBeVisible();
  const code=await page.locator('.room-code strong').innerText();
  const context=await browser.newContext(); const friend=await context.newPage();
  try {
    await friend.goto('/'); await friend.getByLabel('What should we call you?').fill('Bob'); await friend.getByLabel('Room code',{exact:true}).fill(code); await friend.getByRole('button',{name:'Join table'}).click();
    await expect(friend.getByText('Your table is ready.')).toBeVisible();
    await page.getByRole('button',{name:'I’m ready'}).click();
    await expect(page.getByRole('button',{name:'Not ready yet'})).toBeVisible();
    await friend.getByRole('button',{name:'I’m ready'}).click();
    await expect(page.getByRole('button',{name:'Start the game'})).toBeEnabled();
    await page.getByRole('button',{name:'Start the game'}).click();
    await expect(page.locator('.board-meta')).toContainText('78 in pool');
    const active=await page.getByRole('button',{name:'Draw a tile'}).isEnabled()?page:friend;
    await active.getByRole('button',{name:'Draw a tile'}).click();
    await expect(page.locator('.board-meta')).toContainText('77 in pool');
    await page.reload(); await expect(page.locator('.board-meta')).toContainText('77 in pool');
    await page.getByRole('button',{name:'How to play'}).click(); await expect(page.getByRole('dialog')).toBeVisible(); await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).not.toBeVisible();
    expect(errors).toEqual([]);
  } finally { await context.close(); }
});
test('rack selection, opening validation, undo and submit work in the browser', async ({ page }) => {
  await page.addInitScript(()=>sessionStorage.setItem('tile-table-seat-v1',JSON.stringify({code:'TEST23',token:'a'.repeat(64)})));
  await page.goto('/'); await expect(page.getByRole('heading',{name:'Make your move.'})).toBeVisible();
  for (const name of ['red 10','blue 10','black 10']) await page.getByRole('button',{name,exact:true}).click();
  await page.getByRole('button',{name:'+ New set',exact:true}).click();
  await expect(page.getByRole('status')).toContainText('30 opening points');
  await page.getByRole('button',{name:'Undo',exact:true}).click(); await expect(page.getByRole('button',{name:'Submit move'})).toBeDisabled();
  await page.getByRole('button',{name:'Redo',exact:true}).click(); await expect(page.getByRole('button',{name:'Submit move'})).toBeEnabled();
  await page.getByRole('button',{name:'Submit move'}).click();
  await expect(page.getByRole('heading',{name:'Bob is thinking.'})).toBeVisible();
  await expect(page.locator('.player').filter({hasText:'Alice'})).toContainText('1 tiles · Opened');
  await expect(page.locator('.meld .tile')).toHaveCount(3);
});
test('joker release and reuse survive reload; mobile board fits the viewport', async ({ page }) => {
  await page.addInitScript(()=>sessionStorage.setItem('tile-table-seat-v1',JSON.stringify({code:'JOKER2',token:'a'.repeat(64)})));
  await page.goto('/'); await expect(page.getByRole('heading',{name:'Make your move.'})).toBeVisible();
  await page.getByRole('button',{name:'red 5',exact:true}).click();
  await page.getByLabel('Insertion position').selectOption('red-6-0');
  await page.getByRole('button',{name:'Place selected'}).click();
  await page.getByRole('button',{name:'Joker',exact:true}).click();
  await page.getByRole('button',{name:'Release joker',exact:true}).click();
  await page.reload(); await expect(page.locator('.rack').getByRole('button',{name:'Joker',exact:true})).toBeVisible();
  for (const name of ['Joker','blue 10','black 10']) await page.getByRole('button',{name,exact:true}).click();
  await page.getByRole('button',{name:'+ New set',exact:true}).click();
  await expect(page.getByRole('button',{name:'Submit move'})).toBeEnabled();
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:'test-results/table-mobile.png',fullPage:true});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
  await page.getByRole('button',{name:'Submit move'}).click();
  await expect(page.getByRole('heading',{name:'Bob is thinking.'})).toBeVisible();
});

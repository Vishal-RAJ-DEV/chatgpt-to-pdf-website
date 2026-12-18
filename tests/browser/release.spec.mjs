import { test, expect } from "@playwright/test";
import { rasterPng } from "./fixtures.mjs";

test("privacy page is available and uninitialized print route remains isolated",async({page,request})=>{
 await page.goto("/privacy");
 await expect(page.getByRole("heading",{name:"How your conversations are processed"})).toBeVisible();
 const health=await request.get("/api/health");
 expect((await health.json()).phase).toBe("release-candidate");
 const home=await request.get("/");
 expect(home.headers()["x-frame-options"]).toBe("DENY");
});

test("pasted images load only when the user opens the single print preview",async({page,context})=>{
 let outboundRequests=0;
 const asset="https://assets.example.net/release-canary.png";
 await context.route("**/release-canary.png",async(route)=>{
   outboundRequests++;
   await route.fulfill({
     status:200,
     contentType:"image/png",
     body:Buffer.from(rasterPng.split(",")[1],"base64"),
   });
 });
 await page.goto("/features/text-to-pdf");
 await page.locator("#paste-format").selectOption("html");
 await page.locator("#paste-content").fill(
   '<article data-role="assistant"><h2>External media example</h2>'
   +'<img width="350" height="180" alt="External sample" src="'+asset+'"></article>'
 );
 await page.getByRole("button",{name:"Import pasted content"}).click();
 const button=page.getByRole("button",{name:"Open print preview / Save as PDF"});
 await expect(button).toBeVisible();

 await expect(page.getByText(/browser contacts image hosts/)).toBeVisible();
 await expect(page.getByRole("checkbox", {name:/Load external images/})).toHaveCount(0);
 expect(outboundRequests).toBe(0);

 const popup = page.waitForEvent("popup");
 await button.click();
 const preview = await popup;
 const image = preview.getByAltText("External sample");
 await expect(image).toHaveAttribute("src", asset);
 await expect(image).toHaveJSProperty("naturalWidth", 1);
 await expect(preview.locator(".media-placeholder")).toHaveCount(0);
 expect(outboundRequests).toBe(1);
 await preview.close();
});

import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import type { Client } from "pg";
import { describe, expect, it } from "vitest";
import { clientOf, rowsOf } from "./client-of";
import type { Db } from "./client";

describe("clientOf", () => {
  it("returns the driver stored on $client", () => {
    const driver = {
      query: async () => ({ rows: [] }),
      end: async () => {},
    };
    const db = { $client: driver } as unknown as Db;
    expect(clientOf(db)).toBe(driver);
  });

  it("returns a pg client as itself so query can be replaced", async () => {
    const client = {
      query: async () => ({ rows: [{ n: 1 }] }),
    } as unknown as Client;
    const driver = clientOf(client);
    const original = driver.query;
    driver.query = async () => ({ rows: [{ n: 2 }] });
    expect(await client.query("select 1")).toEqual({ rows: [{ n: 2 }] });
    driver.query = original;
    expect(await client.query("select 1")).toEqual({ rows: [{ n: 1 }] });
  });

  it("throws for a Drizzle transaction, whose query is not the driver's", async () => {
    const client = new PGlite();
    try {
      const db = drizzle({ client });
      expect(clientOf(db)).toBe(client);
      await db.transaction(async (tx) => {
        expect(() => clientOf(tx)).toThrow(/Drizzle transaction has no driver client/);
      });
    } finally {
      await client.close();
    }
  });
});

describe("rowsOf", () => {
  it("reads rows from a driver result", () => {
    expect(rowsOf<{ n: number }>({ rows: [{ n: 1 }] })).toEqual([{ n: 1 }]);
  });
});

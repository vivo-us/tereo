// Importing a route's schemas pulls in modules that read the environment at
// load; this stands in for it, as the unit tests do. First import of a script.
import { loadUnitTestEnv } from "../src/tests/setup/testEnv.js";

Object.assign(process.env, loadUnitTestEnv());

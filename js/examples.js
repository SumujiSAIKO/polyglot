/* Example programs. Each is written in one language's style on purpose —
   Polyglot reads them all and shows them in YOUR style. */
(function (G) {
'use strict';
const P = G.Polyglot = G.Polyglot || {};
P.EXAMPLES = [
{ name: 'Hello, loops and lists', lang: 'python', src:
`# A first program
name = "World"
print("Hello, " + name + "!")

total = 0
for i in range(1, 6):
    total += i
print("Sum of 1..5 is", total)

fruits = ["apple", "banana", "cherry"]
fruits.append("date")
for fruit in fruits:
    if fruit.startswith("b"):
        print(fruit.upper())
    elif len(fruit) > 5:
        print(fruit, "is long")
    else:
        print(fruit)
print("cherry is at index", fruits.index("cherry"))
` },
{ name: 'FizzBuzz (written in Java)', lang: 'java', src:
`public class Main {
    static String fizz(int n) {
        if (n % 15 == 0) {
            return "FizzBuzz";
        } else if (n % 3 == 0) {
            return "Fizz";
        } else if (n % 5 == 0) {
            return "Buzz";
        }
        return String.valueOf(n);
    }

    public static void main(String[] args) {
        for (int i = 1; i <= 15; i++) {
            System.out.println(fizz(i));
        }
    }
}
` },
{ name: 'Text tools (written in JavaScript)', lang: 'javascript', src:
`// Working with text
let sentence = "  The quick brown fox  ";
let clean = sentence.trim();
console.log(clean.toUpperCase());
console.log(clean.slice(4, 9));
console.log(clean.includes("fox"));
let words = clean.split(" ");
console.log(words.length + " words");
console.log(words.join("-"));
let name = "Ada";
console.log(\`Hello \${name}, you have \${words.length} words\`);
console.log(clean.replaceAll("o", "0"));
` },
{ name: 'Functions & recursion (written in C++)', lang: 'cpp', src:
`#include <iostream>
using namespace std;

int factorial(int n) {
    if (n <= 1) {
        return 1;
    }
    return n * factorial(n - 1);
}

int main() {
    for (int i = 1; i <= 6; i++) {
        std::cout << i << "! = " << factorial(i) << std::endl;
    }
    std::vector<int> nums{5, 3, 9, 1};
    std::sort(nums.begin(), nums.end());
    cout << "Smallest: " << nums[0] << endl;
    return 0;
}
` },
{ name: 'Maps & errors (written in C#)', lang: 'csharp', src:
`var ages = new Dictionary<string, int>();
ages["Ann"] = 31;
ages["Bo"] = 27;
foreach (var person in ages.Keys)
{
    Console.WriteLine($"{person} is {ages[person]}");
}
try
{
    throw new Exception("Something broke");
}
catch (Exception e)
{
    Console.WriteLine("Caught: " + e.Message);
}
` },
{ name: 'Inner workings tour', lang: 'python', src:
`# Run this, then change the "Inner workings" tab and run it again.
print("7 / 2 =", 7 / 2)
print("-7 % 3 =", -7 % 3)
print("round(2.5) =", round(2.5))
nums = [10, 9, 1]
nums.sort()
print("sorted:", nums)
big = 2147483647
print("big + 1 =", big + 1)
try:
    print("1 == '1' is", 1 == "1")
    print("text + number:", "a" + str(1))
    print("a" + 1)
except Exception as e:
    print("Error:", str(e))
items = [1, 2, 3]
try:
    print("items[-1] =", items[-1])
except Exception as e:
    print("Error:", str(e))
` },
];
})(typeof window !== 'undefined' ? window : globalThis);

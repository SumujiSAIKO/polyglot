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
{ name: 'Classes: pets (written in Python)', lang: 'python', src:
`class Animal:
    def __init__(self, name, sound):
        self.name = name
        self.sound = sound

    def speak(self):
        return self.name + " says " + self.sound

    def __str__(self):
        return "Animal(" + self.name + ")"


class Dog(Animal):
    def __init__(self, name):
        super().__init__(name, "woof")
        self.tricks = []

    def learn(self, trick):
        self.tricks.append(trick)
        return self

    def speak(self):
        return super().speak() + "!"


rex = Dog("Rex")
rex.learn("sit").learn("roll over")
print(rex.speak())
print(rex.name, "knows", len(rex.tricks), "tricks")
cat = Animal("Tom", "meow")
for pet in [rex, cat]:
    print(pet.speak())
print(cat)
` },
{ name: 'Classes: to-do list (written in JavaScript)', lang: 'javascript', src:
`// A small to-do list kept in an object
class TodoList {
  constructor(owner) {
    this.owner = owner;
    this.items = [];
  }

  add(task) {
    this.items.push({ task: task, done: false });
    return this.items.length;
  }

  finish(index) {
    this.items[index].done = true;
  }

  report() {
    let done = 0;
    for (const item of this.items) {
      if (item.done) {
        done++;
      }
    }
    return \`\${this.owner}: \${done} of \${this.items.length} done\`;
  }
}

const list = new TodoList("Sam");
list.add("Write code");
list.add("Test it");
const count = list.add("Ship it");
list.finish(0);
console.log(count + " tasks");
console.log(list.report());
` },
{ name: 'Classes: bank account (written in Java)', lang: 'java', src:
`import java.util.*;

public class Main {
    static class Account {
        private String owner;
        private int balance = 0;

        Account(String owner) {
            this.owner = owner;
        }

        void deposit(int amount) {
            if (amount <= 0) {
                throw new IllegalArgumentException("Deposit must be positive");
            }
            balance += amount;
        }

        int getBalance() {
            return balance;
        }

        public String toString() {
            return owner + ": $" + balance;
        }
    }

    static class Savings extends Account {
        private int ratePercent;

        Savings(String owner, int ratePercent) {
            super(owner);
            this.ratePercent = ratePercent;
        }

        void addInterest() {
            deposit(getBalance() * ratePercent / 100);
        }
    }

    public static void main(String[] args) {
        Savings s = new Savings("Ann", 50);
        s.deposit(100);
        s.addInterest();
        System.out.println(s);
        try {
            s.deposit(-5);
        } catch (Exception e) {
            System.out.println("Error: " + e.getMessage());
        }
    }
}
` },
{ name: 'Classes: shapes (written in C#)', lang: 'csharp', src:
`using System;

class Shape
{
    public string Name;

    public Shape(string name)
    {
        Name = name;
    }

    public virtual double Area()
    {
        return 0;
    }

    public override string ToString()
    {
        return $"{Name} with area {Area()}";
    }
}

class Rectangle : Shape
{
    double w, h;

    public Rectangle(double w, double h) : base("Rectangle")
    {
        this.w = w;
        this.h = h;
    }

    public override double Area()
    {
        return w * h;
    }
}

class Square : Rectangle
{
    public Square(double side) : base(side, side)
    {
        Name = "Square";
    }
}

class Program
{
    static void Main()
    {
        var shapes = new List<Shape> { new Rectangle(2, 3), new Square(4) };
        foreach (var s in shapes)
        {
            Console.WriteLine(s);
        }
        Console.WriteLine("Total: " + (shapes[0].Area() + shapes[1].Area()));
    }
}
` },
{ name: 'Classes: counters (written in C++)', lang: 'cpp', src:
`#include <iostream>
#include <string>
using namespace std;

class Counter {
private:
    string label;
    int count;

public:
    Counter(string label) : label(label), count(0) {}

    void tick() {
        count++;
    }

    int value() {
        return count;
    }

    string describe() {
        return label + " = " + to_string(count);
    }
};

class StepCounter : public Counter {
    int step;

public:
    StepCounter(string label, int step) : Counter(label) {
        this->step = step;
    }

    void tick() {
        for (int i = 0; i < step; i++) {
            Counter::tick();
        }
    }
};

int main() {
    Counter c("clicks");
    StepCounter s("steps", 5);
    c.tick();
    c.tick();
    s.tick();
    s.tick();
    cout << c.describe() << endl;
    cout << s.describe() << endl;
    cout << "Total: " << c.value() + s.value() << endl;
    return 0;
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
